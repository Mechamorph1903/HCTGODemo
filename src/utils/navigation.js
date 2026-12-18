import { minutesToClockString, runsOf, runTimeAt, stopPassTimes, todayIndex } from "./schedule"



//buckets every stop by its route color and sorts each bucket by stop order, so the graph builder can walk each route in sequence
export const stopGrouper = (stops) => {
    const grouped = {}

    for(const stop of stops){
      if (!grouped[stop.routeId]) grouped[stop.routeId] = []
      grouped[stop.routeId].push(stop)
    }

    for(const routeId in grouped){
      grouped[routeId].sort((a,b) => a.stopNum - b.stopNum)
    }

    return grouped
  }


//graph nodes are keyed by "routeId::stopName" so the same physical stop on two different routes gets two distinct nodes
export const nodeKey = (routeId, name) => `${routeId}::${name}`

export function findNearestStop(lat, lng, allStops){
	let minimumDistance = Infinity
	let closestStop = null
	for(const stop of allStops){
		//The formula for distance between two lat/lng coordinates is called the Haversine formula — it accounts for the curvature of the Earth. 
		//But for short distances within a city, a simpler approximation works fine. It's not perfectly accurate in miles but it correctly identifies which stop is closest
		const distance = Math.sqrt((stop.coords[0] - lat) * (stop.coords[0] - lat) + (stop.coords[1] - lng) * (stop.coords[1] - lng))
		if (distance < minimumDistance) {
			minimumDistance = distance
			closestStop = stop
		}
	}

	return closestStop
}

//mapbox bills the search box api per session, where a session is one suggest-then-retrieve
//cycle. this used to be generated once when the module loaded and reused for the life of the
//app, so every search a rider ever made billed as a single session - cheap, but not how the api
//is meant to be used. a fresh token starts when the rider begins typing and is retired the
//moment they pick a result.
const newToken = () => 'xxxx-xxxx-xxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

let sessionToken = newToken()

//called when a search box is cleared or a fresh search begins
export const startSearchSession = () => { sessionToken = newToken() }

//everywhere this app can plan a trip to, as [west, south, east, north]. roughly forty
//kilometres around hattiesburg - wide enough for anywhere a rider might walk to a stop from,
//far tighter than the country. proximity only BIASED results toward the city, so someone typing
//their own street in dallas got their own street back, and every one of those was a billed
//search session for an address no bus will ever reach
export const COVERAGE_BBOX = [-89.75, 31.00, -88.85, 31.65]

//address/POI autocomplete via mapbox search box, limited to the coverage area
export const geocodeAddress = async (searchText) => {
	const url = `https://api.mapbox.com/search/searchbox/v1/suggest?q=${encodeURIComponent(searchText)}&session_token=${sessionToken}&proximity=-89.2903,31.3271&bbox=${COVERAGE_BBOX.join(',')}&access_token=${process.env.EXPO_PUBLIC_MAPBOX_TOKEN}&limit=5&country=US&types=address,poi,place`
	try {
    const data = await fetch(url);
    const res = await data.json();
    return res.suggestions || [];
  } catch (error) {
    console.error("Geocoding fetch failed:", error);
    return [];
  }
}

//once the rider picks a suggestion from geocodeAddress, this resolves it to actual coordinates
export const retrievePlace = async (suggestion_id) => {
	const url = `https://api.mapbox.com/search/searchbox/v1/retrieve/${suggestion_id}?session_token=${sessionToken}&access_token=${process.env.EXPO_PUBLIC_MAPBOX_TOKEN}`
	try {
    const data = await fetch(url);
    const res = await data.json();
	
    //the session ends when the rider commits to a result, so the next search starts a new one
    sessionToken = newToken()

    return res.features[0].geometry.coordinates || [];
  } catch (error) {
    console.error("Geocoding fetch failed:", error);
    return [];
  }
}

//pulls turn-by-turn walking directions from mapbox for the walk portions of a trip (walk to first stop, transfers, walk from last stop to destination)
//Directions is the one mapbox api here billed per request, and the same walk legs get asked for
//over and over: each trip option wants "walk to Main St", and a re-plan asks for all of them
//again. keyed to about 10m of precision, which is finer than the walk itself is meaningful at.
const walkDirectionsCache = new Map()
const WALK_CACHE_LIMIT = 200

const walkCacheKey = (a, b) =>
	`${a[0].toFixed(4)},${a[1].toFixed(4)}>${b[0].toFixed(4)},${b[1].toFixed(4)}`

//turn-by-turn for one walking leg. legs are always short - to a stop, between two stops, or a
//capped direct walk - so anything long is a bug upstream, not a walk worth buying directions
//for. the straight line and the estimate go back instead, and mapbox is never called
const MAX_DIRECTIONS_METERS = 5000

export const getWalkingDirections =  async (originCoords, destCoords) => {
	const cacheKey = walkCacheKey(originCoords, destCoords)
	if (walkDirectionsCache.has(cacheKey)) return walkDirectionsCache.get(cacheKey)

	const meters = distanceMeters(originCoords[0], originCoords[1], destCoords[0], destCoords[1])
	if (meters > MAX_DIRECTIONS_METERS) {
		console.log('walk too long for directions, estimating instead:', Math.round(meters), 'm')
		return {
			duration: Math.max(1, Math.round(metersToWalkMinutes(meters))),
			geometry: { type: "LineString", coordinates: [[originCoords[1], originCoords[0]], [destCoords[1], destCoords[0]]] },
			steps: null,
		}
	}

	//[lng,lat]
	//alternatives was on, but only routes[0] is ever read - it was paying latency and payload
	//for walking routes the app then threw away
	const url = `https://api.mapbox.com/directions/v5/mapbox/walking/${originCoords[1]},${originCoords[0]};${destCoords[1]},${destCoords[0]}?steps=true&geometries=geojson&access_token=${process.env.EXPO_PUBLIC_MAPBOX_TOKEN}`
	try {
		const data = await fetch(url);
		const res = await data.json();
		const duration = Math.round(res.routes[0].duration / 60)
		const geometry = res.routes[0].geometry
		const steps = res.routes[0].legs[0].steps.map(s => ({
				instruction: s.maneuver.instruction,
				distance: Math.round(s.distance),
				duration: Math.round(s.duration / 60)
			}))

		const result = { duration, geometry, steps }

		//crude cap so a long session cannot grow this without bound
		if (walkDirectionsCache.size >= WALK_CACHE_LIMIT) {
			walkDirectionsCache.delete(walkDirectionsCache.keys().next().value)
		}
		walkDirectionsCache.set(cacheKey, result)

		return result
	} catch (error) {
		console.error("Walking directions fetch failed:", error);
		return [];
	}
}

//straight-line distance in METRES between two lat/lng points, same flat-earth
//approximation used everywhere else in this file. worth having explicitly: raw
//degree deltas are anisotropic (a degree of longitude is ~15% shorter than a
//degree of latitude here), so thresholding on degrees gives an oval, not a circle
export const distanceMeters = (lat1, lng1, lat2, lng2) => {
	const latMeters = (lat1 - lat2) * 111000
	const lngMeters = (lng1 - lng2) * 94800
	return Math.sqrt(latMeters * latMeters + lngMeters * lngMeters)
}

//finds every stop within maxMeters of a point (flat-earth approximation, fine at city scale) - used to find candidate boarding/alighting stops near the origin and destination
export const findStopsWithin = (lat, lng, allStops, maxMeters = 1000) => {
	const results = []
	for (const stop of allStops){
		const latMeters = (stop.coords[0] - lat) * 111000
		const lngMeters = (stop.coords[1] - lng) * 94800
		const distance = Math.sqrt(latMeters * latMeters + lngMeters * lngMeters)

		if (distance < maxMeters){
			results.push({stop: stop, distance: distance })
		}
	}

	return results

}

//rough conversion assuming an average walking pace, used to weight walk edges in minutes like everything else in the graph
export const metersToWalkMinutes = (meters) => (meters * 1.3) / 83

//How long the walks at each end of a trip REALLY take, asked of mapbox rather than estimated.
//
//metersToWalkMinutes is a straight line with a 1.3 detour factor on top, which is close enough
//when the stop is down the same street - 131m estimated at 2.1 minutes is 2.1 minutes on foot.
//It falls apart at a barrier: Montague Blvd to Walk-On's on Hardy St is 779m as the crow flies,
//12 minutes by that model, and 3.5km and 42 minutes actually walking, because Hardy St is four
//lanes and you cross it at a crossing, not where the line goes. A planner that cannot tell those
//apart is one that sends a rider across a highway.
//
//One request covers one end of a trip: up to 24 stops against a single origin, durations only.
//Two of them plan a trip, whatever the size of the network.
const MATRIX_LIMIT = 24

//Not every target is worth asking about, and the API is billed per pair.
//
//The estimate is accurate at short range, where there is no room for a barrier to intervene:
//131m estimated at 2.1 minutes measured 2.1, 218m estimated at 3.4 measured 3.2. It is only
//at distance that it goes wrong. So anything nearer than this is estimated and never asked
//about, which on a typical trip halves what is sent.
const ROUTE_ABOVE_METERS = 300

//And of the rest, only the nearest few matter: the planner will not pick the eleventh nearest
//stop over the first when it costs four times the walking. Asking about it is paying to rank
//something that cannot win.
//this was 8. stops inside ROUTE_ABOVE_METERS are never asked about anyway, so these are only the
//far ones, and past the nearest five the planner was not choosing them - eight was paying for three
//walks per end of every trip that never made it into an option. the matrix is the one mapbox cost
//that grows with every trip planned, so it is the first place to trim
const MATRIX_CANDIDATES = 5

//Walking times do not change between one plan and the next, so the same pair is never bought
//twice in a session. Keyed to about eleven metres, which is finer than any walk this decides.
const walkTimeCache = new Map()
const WALK_TIME_CACHE_LIMIT = 500

//pairs this session looked at and chose not to route - too far down the ranking to be worth an
//element. without this they were reconsidered on every plan and bought on the second one, which
//is how a cached trip still cost a request when nothing about it had changed
const declinedWalks = new Set()
const cacheKey = (from, to) =>
	`${from[0].toFixed(4)},${from[1].toFixed(4)}>${to[0].toFixed(4)},${to[1].toFixed(4)}`

//the cache above used to die with the app, so a rider planning from home every morning bought the
//same walks every morning. these two let walkTimeStore keep it on the phone between launches - this
//file stays free of storage so the planner can still be tested without one.
//oldest first, so reading them back in keeps the same order the cap evicts by
export const exportWalkTimes = () => [...walkTimeCache.entries()]

export const importWalkTimes = (entries) => {
	if (!Array.isArray(entries)) return
	for (const entry of entries) {
		if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'number') continue
		//anything already learned this session is newer than what was saved, so it wins
		if (walkTimeCache.has(entry[0])) continue
		if (walkTimeCache.size >= WALK_TIME_CACHE_LIMIT) break
		walkTimeCache.set(entry[0], entry[1])
	}
}

//a saved cache only helps if the trip starts from the same point, and "current location" never is
//the same point twice - gps wanders by tens of metres, and the cache is keyed to about eleven. so a
//start within this distance of a place the rider saved (home, work) is timed from that place
//instead. the walk is off by under a minute at this range, and every trip from home after the
//first costs no walking requests at that end at all
const ANCHOR_METERS = 60
let walkAnchors = []

//[lat, lng] pairs. set by the trip screen whenever home or work changes
export const setWalkAnchors = (points) => {
	walkAnchors = (points || []).filter((p) => Array.isArray(p) && p.length === 2)
}

const anchored = (point) => {
	for (const a of walkAnchors) {
		if (distanceMeters(point[0], point[1], a[0], a[1]) <= ANCHOR_METERS) return a
	}
	return point
}

//alwaysRoute holds indices that must be routed whatever their distance - the walk from one end
//of the trip to the other is one, because it alone decides whether a walk-only trip is offered,
//and that is the decision the estimate got wrong by half an hour
/** @param {{ alwaysRoute?: number[] }} [options] */
export const walkMinutesTo = async (start, targets, { alwaysRoute = /** @type {number[]} */ ([]) } = {}) => {
	//timed from home or work when the rider is standing at one - see ANCHOR_METERS
	const from = anchored(start)
	const estimate = (t) => metersToWalkMinutes(distanceMeters(from[0], from[1], t[0], t[1]))
	const forced = new Set(alwaysRoute)

	const known = (t) => walkTimeCache.has(cacheKey(from, t))
	const ranked = targets
		.map((t, index) => ({ t, index, meters: distanceMeters(from[0], from[1], t[0], t[1]) }))
		.sort((a, b) => a.meters - b.meters)

	//what actually needs routing: far enough that the estimate could be wrong, not already
	//known, and among the nearest few - the planner will not choose the eleventh nearest stop
	//over the first, so ranking it is paying for something that cannot win
	//forced targets take their slots first. filtering and then cutting to the nearest few dropped
	//the direct walk, because eight stops sat between the rider and it - and the whole point of
	//forcing it is that it is the one answer that must not be estimated
	const mustRoute = ranked.filter(({ t, index }) => forced.has(index) && !known(t))
	const worthRouting = ranked.filter(({ t, meters, index }) =>
		!forced.has(index) && !known(t) && !declinedWalks.has(cacheKey(from, t)) && meters > ROUTE_ABOVE_METERS)
	const room = Math.max(0, Math.min(MATRIX_CANDIDATES, MATRIX_LIMIT) - mustRoute.length)
	const pending = [...mustRoute, ...worthRouting.slice(0, room)]

	//the ones that did not make the cut stay out of it for the rest of the session
	for (const { t } of worthRouting.slice(room)) declinedWalks.add(cacheKey(from, t))

	//mapbox rejects a matrix of fewer than two elements, so one lone target is padded with the
	//next nearest rather than dropped - which is what left the direct walk estimated before
	if (pending.length === 1) {
		const filler = ranked.find(({ t, index }) => index !== pending[0].index && !known(t))
		if (filler) pending.push(filler)
	}

	const answer = () => targets.map((t) => walkTimeCache.get(cacheKey(from, t)) ?? estimate(t))

	if (pending.length < 2) return answer()

	const points = [from, ...pending.map(p => p.t)].map(p => `${p[1]},${p[0]}`).join(';')
	const destinations = pending.map((_, i) => i + 1).join(';')
	const url = `https://api.mapbox.com/directions-matrix/v1/mapbox/walking/${points}?sources=0&destinations=${destinations}&annotations=duration&access_token=${process.env.EXPO_PUBLIC_MAPBOX_TOKEN}`

	try {
		const res = await fetch(url)
		const data = await res.json()
		const seconds = data?.durations?.[0]
		if (!Array.isArray(seconds)) throw new Error(data?.message || 'no durations')

		pending.forEach(({ t }, i) => {
			//null means mapbox found no walking route to it at all, so it keeps the estimate
			const s = seconds[i]
			if (typeof s !== 'number') return
			if (walkTimeCache.size >= WALK_TIME_CACHE_LIMIT) {
				walkTimeCache.delete(walkTimeCache.keys().next().value)
			}
			walkTimeCache.set(cacheKey(from, t), Math.max(1, s / 60))
		})
	} catch (error) {
		//a rider with no signal still gets a route, costed the old way, rather than no route at all
		console.log('walk matrix failed, estimating instead:', error?.message)
	}

	return answer()
}

//furthest a rider is asked to walk to reach a bus, in metres. transit planning normally treats
//400m as the acceptable walk to a stop and 800m as already generous - this was 1000m, which is
//a 13 minute walk, and the walk penalty alone was not holding it back: on 30 minute headways,
//catching one bus earlier saves more than any walk within this radius costs, so the planner
//would happily send someone across town to a different stop. the radius is the real cap
export const MAX_WALK_METERS = 800

//the longest trip the planner will offer as a walk with no bus at all, in minutes, converted
//through the same walking model the planner costs with. six minutes is a walk somebody takes
//without thinking; past that they opened a transit app because they wanted a bus.
//
//this was 2500 metres, which is thirty-nine minutes on foot - so the planner would answer a
//short hop with a half-hour walk and call it the best route
export const MAX_DIRECT_WALK_MINUTES = 6
export const MAX_DIRECT_WALK_METERS = Math.round((MAX_DIRECT_WALK_MINUTES * 83) / 1.3)

//the least time a transfer is allowed to take, even between two routes using the same pole. without
//it a bus arriving at 7:10 "connects" to one leaving at 7:10 - a zero-second change nobody can make,
//since the second bus is not going to wait. real trip planners hold a minimum for the same reason
export const MIN_TRANSFER_MINUTES = 2

//the line drawn for a bus leg, following the route's own shape through every stop the leg
//calls at. it used to snap only the boarding and alighting stops onto the shape and slice
//between the two, which breaks on any route that passes the same place twice: a stop on the
//outbound leg of a doubled-back street snaps just as well to the inbound pass, and when the
//wrong pass wins the drawn line is a short hop while the itinerary below it lists forty stops.
//walking the stops in order fixes that - each stop is matched ahead of the one before it, so
//the line can only ever move forward along the route, and it has to pass through all of them
//Where every stop of a route sits ALONG the route's line, worked out once for the WHOLE route
//rather than leg by leg.
//
//Two things make this hard on a route like Blue, and both were real bugs:
//
//1. The route drives the same street twice, in opposite directions, 20-30 m apart. A stop is
//   nearly as close to the return pass as to the outbound one, so nothing about one stop on its own
//   says which pass it is on. What does is the ORDER of the stops: they run along the shape in
//   stopNum order, once round, so this picks one position per stop that never moves backwards and
//   keeps each stop as near its position as it can.
//
//2. The shape is SPARSE on straight roads: on Blue a vertex every 30 m in town but gaps of 300 to
//   900 m along Hardy St. Matching a stop to the nearest VERTEX is then simply wrong - a stop in the
//   middle of a long gap is hundreds of metres from either end, and is often nearer a vertex of the
//   other pass. So positions here are points on the LINE between vertices (the nearest point of
//   each segment), measured in metres travelled along the shape, not in vertex numbers.
const SNAP_METERS = 80
const SNAP_CANDIDATES = 6
//candidates closer together than this along the shape are one pass, not two
const COLLAPSE_METERS = 40
//how far behind the stop before it a stop may sit before that counts as going backwards. neighbouring
//stops land a few metres out of order on a tight curve
const BACK_TOLERANCE_M = 30
//a step back inside that allowance is not free, only cheap: a run of neighbouring stops must not be
//able to take the other pass of a doubled-back street in reverse order for nothing
const BACK_COST_PER_M = 1
//the shape may begin partway round the route, so one jump back to its start is allowed, but it
//is priced well above any difference in how near a stop is, so it is never taken to save a few metres
const WRAP_COST = 500
//and going backwards a second time is almost never right
const BACKWARD_COST = 5000
//going once round the loop and ending up past where it began is not one lap
const LAP_COST = 5000
//a shape whose ends are this close is a loop; otherwise it is a line and has no closing segment
const CLOSED_SHAPE_METERS = 150

//metres along the shape for every vertex, and whether the shape is a loop. cached per shape array
const shapeMetricsCache = new WeakMap()
const shapeMetrics = (shape) => {
	const hit = shapeMetricsCache.get(shape)
	if (hit) return hit
	const n = shape.length
	const dist = (a, b) => distanceMeters(a.lat, a.lng, b.lat, b.lng)
	const closed = n > 2 && dist(shape[0], shape[n - 1]) <= CLOSED_SHAPE_METERS
	const segCount = closed ? n : n - 1
	const cum = [0]
	for (let i = 0; i < segCount; i++) cum.push(cum[i] + dist(shape[i], shape[(i + 1) % n]))
	const metrics = { n, closed, segCount, cum, length: cum[segCount] }
	shapeMetricsCache.set(shape, metrics)
	return metrics
}

//nearest point of segment i to (lat, lng): distance in metres and position along the shape
const projectOnSegment = (shape, m, i, lat, lng) => {
	const a = shape[i], b = shape[(i + 1) % m.n]
	const ax = a.lng * 94800, ay = a.lat * 111000
	const dx = b.lng * 94800 - ax, dy = b.lat * 111000 - ay
	const px = lng * 94800 - ax, py = lat * 111000 - ay
	const len2 = dx * dx + dy * dy
	const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0
	return { d: Math.hypot(px - t * dx, py - t * dy), s: m.cum[i] + t * (m.cum[i + 1] - m.cum[i]) }
}

//point `s` metres along the shape (wrapping on a loop)
const pointAt = (shape, m, s) => {
	if (m.closed) s = ((s % m.length) + m.length) % m.length
	else s = Math.max(0, Math.min(m.length, s))
	let lo = 0, hi = m.segCount - 1
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1
		if (m.cum[mid] <= s) lo = mid
		else hi = mid - 1
	}
	const a = shape[lo], b = shape[(lo + 1) % m.n]
	const span = m.cum[lo + 1] - m.cum[lo]
	const t = span ? (s - m.cum[lo]) / span : 0
	return [a.lng + (b.lng - a.lng) * t, a.lat + (b.lat - a.lat) * t]
}

//orderedStops: the stops the buses actually call at, in stopNum order. returns Map(stopId -> metres
//along the shape), or null if there is nothing to snap to.
export const snapRouteStops = (shape, orderedStops) => {
	const n = shape?.length ?? 0
	if (n < 2 || !orderedStops?.length) return null
	const m = shapeMetrics(shape)
	if (!(m.length > 0)) return null

	//the places on the line a stop could be: the nearest point of each separate pass that gets
	//reasonably close
	const candidatesFor = (stop) => {
		const lat = stop.coords[0], lng = stop.coords[1]
		const proj = []
		for (let i = 0; i < m.segCount; i++) proj.push(projectOnSegment(shape, m, i, lat, lng))
		const nearest = Math.min(...proj.map(p => p.d))
		const limit = Math.max(SNAP_METERS, nearest + 30)

		const minima = []
		for (let i = 0; i < m.segCount; i++) {
			if (proj[i].d > limit) continue
			const before = m.closed ? proj[(i - 1 + m.segCount) % m.segCount] : proj[i - 1]
			const after = m.closed ? proj[(i + 1) % m.segCount] : proj[i + 1]
			if ((!before || proj[i].d <= before.d) && (!after || proj[i].d <= after.d)) minima.push(proj[i])
		}
		minima.sort((a, b) => a.d - b.d)

		const kept = []
		for (const c of minima) {
			if (kept.length >= SNAP_CANDIDATES) break
			const apart = kept.every(k => {
				const gap = Math.abs(k.s - c.s)
				return (m.closed ? Math.min(gap, m.length - gap) : gap) > COLLAPSE_METERS
			})
			if (apart) kept.push(c)
		}
		if (!kept.length) kept.push(proj.reduce((a, b) => (b.d < a.d ? b : a)))
		return kept
	}

	const cands = orderedStops.map(candidatesFor)
	const last = cands.length - 1

	//cheapest way to place every stop given where the FIRST one goes. the first stop has nothing
	//before it to say which pass it is on, and a route is a loop: however it gets round, it has to
	//come back to about where it started. that closing condition is what rules out starting on
	//the wrong pass, which nothing else can when the shape itself begins partway round the route.
	//
	//cost[c][w]: best total with the latest stop on candidate c, where w is whether the route has
	//already gone back round to the start of the shape
	const solve = (first) => {
		let prevCands = [first]
		let prev = [[first.d, Infinity]]
		const back = [[[null, null]]]

		for (let k = 1; k <= last; k++) {
			const cur = []
			const ptr = []
			for (const c of cands[k]) {
				const row = [Infinity, Infinity]
				const from = [null, null]
				prevCands.forEach((p, pi) => {
					const gap = p.s - c.s
					const behind = gap > BACK_TOLERANCE_M
					const slack = gap > 0 && !behind ? gap * BACK_COST_PER_M : 0
					for (let w = 0; w < 2; w++) {
						const base = prev[pi][w]
						if (base === Infinity) continue
						let nextW = w
						let extra = slack
						if (behind) {
							if (w === 0) { nextW = 1; extra = WRAP_COST } else extra = BACKWARD_COST
						}
						const total = base + extra + c.d
						if (total < row[nextW]) { row[nextW] = total; from[nextW] = [pi, w] }
					}
				})
				cur.push(row)
				ptr.push(from)
			}
			prevCands = cands[k]
			prev = cur
			back.push(ptr)
		}

		let bestC = 0, bestW = 0, best = Infinity
		prev.forEach((row, ci) => row.forEach((v, w) => {
			//having gone round past the start of the shape, the last stop must stop short of the first
			const closes = w === 0 || prevCands[ci].s <= first.s + BACK_TOLERANCE_M
			const total = v + (closes ? 0 : LAP_COST)
			if (total < best) { best = total; bestC = ci; bestW = w }
		}))

		const picked = new Array(cands.length)
		for (let k = last; k >= 0; k--) {
			picked[k] = (k === 0 ? first : cands[k][bestC]).s
			if (k === 0) break
			const from = back[k][bestC][bestW]
			bestC = from[0]
			bestW = from[1]
		}
		return { best, picked }
	}

	let winner = null
	for (const first of cands[0]) {
		const result = solve(first)
		if (!winner || result.best < winner.best) winner = result
	}

	return new Map(orderedStops.map((s, k) => [s.id, winner.picked[k]]))
}

//how far along a ride each of its stops is, in metres from the stop the rider boards at. measured
//the way rideShapeCoords below measures the drawn line, so a stop sits on the line exactly where
//the rider sees it. null when the route has no snap to measure from. live navigation reads this
//(see rideTracker.js)
export const rideStopMeters = (shape, stops, snapped) => {
	if (!shape?.length || !stops?.length || !snapped || !stops.every(s => snapped.has(s.id))) return null
	const m = shapeMetrics(shape)
	const out = [0]
	for (let k = 1; k < stops.length; k++) {
		const diff = snapped.get(stops[k].id) - snapped.get(stops[k - 1].id)
		const step = diff >= 0 ? diff : (diff >= -BACK_TOLERANCE_M ? 0 : diff + m.length)
		out.push(Math.min(out[k - 1] + step, m.length))
	}
	return out
}

export const rideShapeCoords = (shape, stops, snapped) => {
	if (!shape?.length) return []
	if (shape.length === 1) return [[shape[0].lng, shape[0].lat]]

	//a route that has been snapped as a whole already knows where each of these stops is, and which
	//pass of the street each is on. the leg is then just the stretch of line between the first
	//stop's position and the last, taking the long way round only where the stops themselves do
	if (!stops?.length) return []
	const positions = snapped && stops.every(s => snapped.has(s.id)) ? stops.map(s => snapped.get(s.id)) : null
	if (positions) {
		const m = shapeMetrics(shape)
		let advance = 0
		for (let k = 1; k < positions.length; k++) {
			const diff = positions[k] - positions[k - 1]
			//a small step back is two stops snapping out of order, not a lap
			advance += diff >= 0 ? diff : (diff >= -BACK_TOLERANCE_M ? 0 : diff + m.length)
		}
		//a full lap is the most a single leg can ever cover
		advance = Math.min(advance, m.length)

		const from = positions[0]
		const to = from + advance
		const out = [pointAt(shape, m, from)]
		//every vertex strictly between, unrolled so a leg can run past the end of the loop
		const laps = m.closed ? Math.floor(to / m.length) + 1 : 1
		for (let lap = 0; lap < laps; lap++) {
			for (let i = 0; i < m.segCount; i++) {
				const at = m.cum[i] + lap * m.length
				if (at > from && at < to) out.push([shape[i].lng, shape[i].lat])
			}
		}
		out.push(pointAt(shape, m, to))
		return out
	}

	//no snap for this route (or a stop missing from it): snap this leg's own stops, which is what
	//this function did on its own before. fine on a route that never doubles back
	//closest point anywhere on the shape
	const nearestIndex = (lat, lng) => {
		let best = 0, bestDist = Infinity
		for (let i = 0; i < shape.length; i++) {
			const d = distanceMeters(shape[i].lat, shape[i].lng, lat, lng)
			if (d < bestDist) { bestDist = d; best = i }
		}
		return best
	}

	//the first index at or after `from` that this stop sits on. a point within SNAP_METERS is
	//taken as soon as the walk away from it begins, because the first pass that reaches the stop
	//is the one the bus serves it on - a route that comes back down the same street later must
	//not win the match. with nothing that close, the nearest point anywhere ahead is used
	const indexAhead = (lat, lng, from) => {
		let best = from, bestDist = Infinity, reached = false
		for (let j = 0; j < shape.length; j++) {
			const idx = (from + j) % shape.length
			const d = distanceMeters(shape[idx].lat, shape[idx].lng, lat, lng)
			if (d < bestDist) {
				bestDist = d
				best = idx
				reached = d <= SNAP_METERS
			} else if (reached) {
				break
			}
		}
		return best
	}

	//One slice of the route's own shape, from where the rider boards to where they get off.
	//
	//The stops in between decide how far that slice runs, but they never appear in it. Each is
	//matched ahead of the one before, and all that is kept is how far the ride has advanced -
	//so the line is always a single unbroken run of shape points.
	//
	//Both halves of that matter, and each was a bug on its own. Snapping every stop AND emitting
	//each hop separately let a bad match insert a stop position into the line: Blue's loop came
	//out as 792 points from a 224 point shape, with straight jumps where it doubled back. Then
	//snapping only the boarding and alighting stops ended the line at the FIRST time the route
	//passes the alighting stop - so a ride that goes out, comes back and gets off on the return
	//stopped drawing halfway, while the itinerary still listed the stops beyond it.
	const stepsBetween = (a, b) => {
        let diff = b - a;
        if (diff < 0 && diff >= -20) return 0;
        return (diff + shape.length) % shape.length;
    }

	const board = nearestIndex(stops[0].lat, stops[0].lng)
	let cursor = board
	let advance = 0
    
	for (let k = 1; k < stops.length; k++) {
		const next = indexAhead(stops[k].lat, stops[k].lng, cursor)
		advance += stepsBetween(cursor, next)
		cursor = next
	}
    
	//a full lap is the most a single leg can ever cover
	advance = Math.min(advance, shape.length)

	const out = []
	let i = board
	for (let n = 0; n <= advance; n++) {
		out.push([shape[i].lng, shape[i].lat])
		i = (i + 1) % shape.length
	}
	return out
}

//Would walking from this stop to this point cross the route's own line - the road the bus drives?
//
//Mapbox cannot answer this. Its walking profile will happily cross a four lane highway wherever the
//map allows it, so a stop directly across Hardy St from a destination comes back as a two minute
//walk - and the planner, which wants to save time, sends the rider across the highway to get it.
//A walk time cannot flag that, so this looks at the geometry instead: the straight walk from the
//stop to the point either cuts the route's line or it does not. A bus stops on its own side of the
//road, so a walk that cuts the line is a walk to the other side.
//
//Straight rather than the real path, which is a proxy: it can miss a crossing that Mapbox's path
//makes at a crosswalk, but it never flags a rider who stays on their own side.
//
//the first few metres of the walk are ignored. a stop stands a few metres from the line it is
//served from, and walking away from it must not count as cutting it
const CROSSING_IGNORE_FIRST_METERS = 6

//snapped is accepted so callers do not have to change, and is not needed: the whole shape is
//checked, which covers both passes of a street the route drives twice
export const crossesRoute = (shape, snapped, stop, point) => {
	if (!shape?.length || shape.length < 2 || !point) return false
	const m = shapeMetrics(shape)

	//everything in metres from the stop, the same flat-earth model as the rest of this file
	const toXY = (lat, lng) => [(lng - stop.coords[1]) * 94800, (lat - stop.coords[0]) * 111000]
	const [rx, ry] = toXY(point[0], point[1])
	const walkLen = Math.hypot(rx, ry)
	if (walkLen <= CROSSING_IGNORE_FIRST_METERS) return false

	const cross = (ax, ay, bx, by) => ax * by - ay * bx
	for (let i = 0; i < m.segCount; i++) {
		const a = shape[i], b = shape[(i + 1) % m.n]
		const [qx, qy] = toXY(a.lat, a.lng)
		const [bx, by] = toXY(b.lat, b.lng)
		const sx = bx - qx, sy = by - qy

		const denom = cross(rx, ry, sx, sy)
		if (Math.abs(denom) < 1e-9) continue //walking along the line, not across it

		const t = cross(qx, qy, sx, sy) / denom //how far along the walk, 0 to 1
		const u = cross(qx, qy, rx, ry) / denom //how far along this piece of the route, 0 to 1
		if (u >= 0 && u <= 1 && t <= 1 && t * walkLen > CROSSING_IGNORE_FIRST_METERS) return true
	}
	return false
}

// top-N nearest stops by raw distance, not just the single closest —
// needed because return-stop pairs sit at ~identical coordinates
export function findNearestStops(lat, lng, allStops, n = 3) {
    return [...allStops]
        .map(stop => ({
            stop,
            distance: Math.sqrt((stop.coords[0] - lat) ** 2 + (stop.coords[1] - lng) ** 2)
        }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, n)
        .map(entry => entry.stop)
}

//every minute any bus passes this stop today, in order. the runs themselves (and when each bus is
//docked) come from runsOf in schedule.js, which the route page uses too
const allPassTimes = (route, stop) => stopPassTimes(route, stop.minuteOffset)

// how far (in minutes) the current time sits from this stop's nearest scheduled pass
export const scheduleAlignment = (route, stop, nowMin) => {
    const localNow = nowMin - Math.floor(nowMin / 1440) * 1440
    const times = allPassTimes(route, stop)
    if (!times.length) return Infinity
    return Math.min(...times.map(t => Math.abs(t - localNow)))
}

export const buildLineCoords = (route, routeStops) => {
    if (route.detourShapePoints?.length) {
        return route.detourShapePoints.map(p => [p.lng, p.lat])
    }
    if (route.shapePoints?.length) {
        return route.shapePoints.map(p => [p.lng, p.lat])
    }
    const coords = routeStops.map(stop => [stop.coords[1], stop.coords[0]])
    if (routeStops.length > 1) coords.push(coords[0])
    return coords
}

//every route a rider can transfer onto from this stop, by following its links to the stops at the
//other end. this is what the transfer dots and the stop popup show - drawn from each route's own
//colour, where they used to paint the stored connection string ("gold") straight in as a colour,
//which showed nothing for any route not named after one
export const transferRoutesOf = (stop, allStops, routes) => {
	const routeIds = new Set()
	for (const id of stop?.transfer?.stopIds || []) {
		const other = allStops.find(s => s.id === id)
		if (other && other.routeId !== stop.routeId) routeIds.add(other.routeId)
	}
	return [...routeIds].map(id => routes.find(r => r.id === id)).filter(Boolean)
}

export const resolveBusRoute = (trackerName, busDocs, routes) => {
    const busDoc = busDocs.find(b => b.trackerName === trackerName)
    if (!busDoc) return null
    const assigned = routes.find(r => r.id === busDoc.assignedRouteId && r.isActive !== false)
    if (assigned) return assigned
    return routes.find(r => r.id === busDoc.homeRouteId) || null
}

export const estimateBusETA = (busPosition, boardingStop, route, routeStops) => {
    const nearest = findNearestStop(busPosition.geometry.y, busPosition.geometry.x, routeStops)
    if (!nearest) return null
    let minutesAway = boardingStop.minuteOffset - nearest.minuteOffset
    if (minutesAway <= 0) minutesAway += route.frequency[0]
    return Math.max(1, Math.round(minutesAway))
}


//fetches the real walking directions for an option built with walkDetail false. called when the
//rider actually opens an option, which is the only point the turn-by-turn is worth paying for.
//returns a new object rather than mutating, so react sees the change.
export const hydrateWalkDirections = async (option) => {
	if (!option?.segments?.some(s => s.mode === "walk" && s.walkDetail === false)) return option

	const segments = await Promise.all(option.segments.map(async (seg) => {
		if (seg.mode !== "walk" || seg.walkDetail !== false) return seg
		if (!seg.walkFrom || !seg.walkTo) return seg

		const a = seg.walkFrom
		const b = seg.walkTo
		const { duration, geometry, steps } = await getWalkingDirections([a[1], a[0]], [b[1], b[0]])
		if (!geometry) return seg

		return { ...seg, minutes: duration, geometry, steps, walkDetail: true }
	}))

	//nothing came back (no signal, or no walking route): hand back the same option. a fresh copy
	//every time looked like a change to the trip screen, which asked again straight away - forever
	if (segments.every((seg, i) => seg === option.segments[i])) return option

	//walk legs were estimated, so the total needs redoing against what the real routes came back as
	const walkDelta = segments.reduce((sum, seg, i) => {
		if (seg.mode !== "walk") return sum
		return sum + (seg.minutes - option.segments[i].minutes)
	}, 0)

	return { ...option, segments, totalMin: option.totalMin + walkDelta }
}




//Raptor Implementation Start
//Route Timetable
//withDelays moves today's buses by whatever delay dispatch has posted on the route, the same rule
//the stop times on the route screen use (see schedule.js). a trip planned for another day leaves
//it off, because today's delay says nothing about next tuesday
//day is the weekday the search starts on (0 sunday to 6 saturday), and the day after it is the
//second half of the 48 hours. today unless the rider has picked a time on another day, since a
//route's runs can differ from one day to the next
export const timetableBuilder = (routes, allStops, { withDelays = false, day = todayIndex() } = {}) => {
    const groupedStops = stopGrouper(allStops);
    const routesById = {};

    for (const route of routes) {
        if (route.isActive === false || route.outOfService === true) continue;

        const stops = groupedStops[route.id] || [];
        const skipped = new Set(route.skippedStops || []);
        const activeStops = stops.filter(s => !skipped.has(s.id));
        if (activeStops.length === 0) continue;

        // The 2-Lap Trick: Let riders route through the terminal
        const lapStops = [...activeStops, ...activeStops];
        const stopIds = lapStops.map(s => s.id);
        
        const trips = [];
        const status = route.routeStatus;
        const delay = withDelays && status?.status === "Active" && status?.type === "Delay" ? (Number(status.time) || 0) : 0;

        // 48-hour scan (the day and the day after), one trip per run (see runsOf)
        for (const [dayOffset, weekday] of [[0, day], [1440, (day + 1) % 7]]) {
            const runs = runsOf(route, weekday);
            runs.forEach((run, runIndex) => {
                //the second lap is this same bus going round again - its next run that day - so a rider
                //can stay on through the terminal. on the old evenly spaced runs this is exactly one
                //loop later
                const next = runs.slice(runIndex + 1).find(other => other.bus === run.bus) ?? null;
                //and the bus coming back round to the first stop once this run is done, a loop after it
                //left - so a rider can still get off there on the last run of the day, before the bus
                //is parked. a run that ends early never gets back
                const back = { start: run.start + route.frequency[0], end: run.end ?? run.start + route.frequency[0] };
                const secondLap = (offset) => {
                    const times = [next && runTimeAt(next, offset), runTimeAt(back, offset)].filter(t => t != null);
                    return times.length ? Math.min(...times) : null;
                };
                const stopTimes = lapStops.map((stop, index) => {
                    // a docked bus does not reach stops past its end time. Infinity is never
                    // boarded or arrived at, so RAPTOR needs no change to respect it
                    // the end time is checked before the delay goes on: a late bus still finishes its run
                    const time = index >= activeStops.length ? secondLap(stop.minuteOffset) : runTimeAt(run, stop.minuteOffset);
                    if (time == null) return Infinity;
                    return dayOffset === 0 ? time + dayOffset + delay : time + dayOffset;
                });

                trips.push({
                    //reconstructJourney reads the route back as everything before the first "_", so a
                    //run's id never carries one
                    tripId: `${route.id}_d${dayOffset}_${String(run.id ?? runIndex).replace(/_/g, '-')}`,
                    routeId: route.id,
                    stopTimes
                });
            });
        }
        routesById[route.id] = { id: route.id, stopIds, trips };
    }
    return routesById;
};


//Transfer BUilder
//Why RAPTOR needs this conceptually
// RAPTOR doesn't use a giant web of edges like Dijkstra. Instead, RAPTOR operates on a "tick-tock" rhythm for every round.

// Tick (Ride the buses):
// RAPTOR looks at a stop you reached, gets on the bus, and scans down the route array we just built. It marks down the arrival time for every stop down the line.
// Result: You are now standing at Stop B.

// Tock (Walk to transfers):
// But what if you need to catch the Blue Line, and the Blue Line doesn't serve Stop B? It serves Stop C, which is across the street. Because RAPTOR isn't a graph, it has no idea Stop C is across the street.
// So, after every "Tick", RAPTOR pauses and checks a simple list: "I am at Stop B. Can I walk anywhere else?"
// It looks at your transfer map, sees it takes 2 minutes to walk to Stop C, and updates Stop C's arrival time so you can catch the Blue Line in the next round.

// If you don't have this map, riders can never change buses!
export const buildTransfers = (allStops) => {
    const transfers = {};
    const stopById = {};
    for (const stop of allStops) {
        stopById[stop.id] = stop;
        transfers[stop.id] = [{ target: stop.id, duration: 0 }];
    }

    for (const stop of allStops) {
        for (const otherId of stop.transfer?.stopIds || []) {
            const other = stopById[otherId];
            if (!other) continue;
            
            const meters = distanceMeters(stop.coords[0], stop.coords[1], other.coords[0], other.coords[1]);
            const walkMins = Math.max(MIN_TRANSFER_MINUTES, Math.round(metersToWalkMinutes(meters)));

            transfers[stop.id].push({ target: otherId, duration: walkMins });
            
            const otherAlreadyHasIt = transfers[other.id].some(t => t.target === stop.id);
            if (!otherAlreadyHasIt) transfers[other.id].push({ target: stop.id, duration: walkMins });
        }
    }
    return transfers;
};

//RAPTOR 
// This is the core RAPTOR algorithm. It takes the pre-built timetable and transfers, 
// and returns the absolute earliest arrival times and the path taken to get there.

export const runRaptor = (originStops, timetable, transfers, startMin, maxRounds = 3) => {
    // earliestArrival tracks absolute best time regardless of transfers (to quickly prune bad routes)
    /** @type {Record<string, number>} */
    const earliestArrival = {};
    // roundArrivals[k] tracks the best time using exactly k buses. This builds our Pareto set!
    // typed for the TypeScript screens that read these: as bare {} literals they are objects with
    // no keys, so trip.tsx indexing one by stop id was a compile error
    /** @type {Record<string, number>[]} minute each stop is reached using exactly k buses */
    const roundArrivals = Array(maxRounds + 1).fill(null).map(() => ({}));
    /** @type {Record<string, any>[]} how that stop was reached in round k */
    const parents = Array(maxRounds + 1).fill(null).map(() => ({})); 

    for (const routeId in timetable) {
        for (const stopId of timetable[routeId].stopIds) {
            earliestArrival[stopId] = Infinity;
            for (let k = 0; k <= maxRounds; k++) roundArrivals[k][stopId] = Infinity;
        }
    }

    // Seed the board (Round 0 = Walking to first stop)
    let markedStops = new Set();
    for (const { stop, walkMins } of originStops) {
        const arrTime = startMin + walkMins;
        earliestArrival[stop.id] = arrTime;
        roundArrivals[0][stop.id] = arrTime;
        markedStops.add(stop.id);
        parents[0][stop.id] = { via: 'walk_from_origin', time: arrTime, boardStop: null };
    }

    for (let k = 1; k <= maxRounds; k++) {
        // Find which routes touch stops improved in round k-1
        const routesToScan = new Set();
        for (const stopId of markedStops) {
            for (const routeId in timetable) {
                if (timetable[routeId].stopIds.includes(stopId)) routesToScan.add(routeId);
            }
        }

        markedStops.clear();

        // TICK: Ride the buses
        for (const routeId of routesToScan) {
            const routeData = timetable[routeId];
            let activeTrip = null; 
            let boardStopId = null;

            for (let i = 0; i < routeData.stopIds.length; i++) {
                const stopId = routeData.stopIds[i];

                if (activeTrip !== null) {
                    const arrivalTime = activeTrip.stopTimes[i];
                    // If this bus drops us off faster than the best time for THIS round, or best time overall
                    if (arrivalTime < Math.min(earliestArrival[stopId], roundArrivals[k][stopId])) {
                        roundArrivals[k][stopId] = arrivalTime;
                        earliestArrival[stopId] = arrivalTime;
                        markedStops.add(stopId);
                        parents[k][stopId] = { via: activeTrip.tripId, boardStop: boardStopId, time: arrivalTime };
                    }
                }

                // Can we board a bus here based on our time from the PREVIOUS round?
                const timeWeCanBoard = roundArrivals[k - 1][stopId];
                if (timeWeCanBoard !== Infinity) {
                    let earliestTripWeCanCatch = null;
                    for (const trip of routeData.trips) {
                        if (trip.stopTimes[i] >= timeWeCanBoard) {
                            if (!earliestTripWeCanCatch || trip.stopTimes[i] < earliestTripWeCanCatch.stopTimes[i]) {
                                earliestTripWeCanCatch = trip;
                            }
                        }
                    }

                    if (earliestTripWeCanCatch !== null) {
                        if (activeTrip === null || earliestTripWeCanCatch.stopTimes[i] < activeTrip.stopTimes[i]) {
                            activeTrip = earliestTripWeCanCatch;
                            boardStopId = stopId;
                        }
                    }
                }
            }
        }

        // TOCK: Walk between transfers
        const stopsToTransferFrom = Array.from(markedStops);
        for (const stopId of stopsToTransferFrom) {
            const possibleTransfers = transfers[stopId] || [];
            for (const transfer of possibleTransfers) {
                const arrivalAtTarget = roundArrivals[k][stopId] + transfer.duration;
                if (arrivalAtTarget < Math.min(earliestArrival[transfer.target], roundArrivals[k][transfer.target])) {
                    roundArrivals[k][transfer.target] = arrivalAtTarget;
                    earliestArrival[transfer.target] = arrivalAtTarget;
                    markedStops.add(transfer.target);
                    parents[k][transfer.target] = { via: 'transfer', fromStop: stopId, time: arrivalAtTarget };
                }
            }
        }

        if (markedStops.size === 0) break;
    }

    return { roundArrivals, parents };
};

// This takes the 'parents' dictionary from RAPTOR and the winning final stop,
// and walks backwards to build the segments array your UI expects.
// Extracts the segments for a specific round k, fully formatted for the UI
export const reconstructJourney = (k, parents, targetStopId, timetable, stopById, startMin) => {
    const segments = [];
    let currentStop = targetStopId;
    let currentRound = k;

    while (currentStop && currentRound >= 0) {
        const p = parents[currentRound][currentStop];
        if (!p) break;

        if (p.via === 'walk_from_origin') {
            // Reached the start. The initial GPS walk is added dynamically in trip.tsx.
            break; 

        } else if (p.via === 'transfer') {
            // We are walking BACKWARDS. So the bus leg we are transferring TO is the one we just pushed!
            const nextBusLeg = segments[segments.length - 1];
            
            const fromStopObj = stopById[p.fromStop];
            const toStopObj = stopById[currentStop];
            const walkMeters = distanceMeters(fromStopObj.coords[0], fromStopObj.coords[1], toStopObj.coords[0], toStopObj.coords[1]);
            
            if (nextBusLeg && nextBusLeg.mode !== 'walk') {
                // Glue the transfer info directly onto the bus leg so the UI can render it
                nextBusLeg.transfer = {
                    fromStop: fromStopObj.name,
                    fromRoute: fromStopObj.routeId,
                    minutes: p.time - parents[currentRound][p.fromStop].time, 
                    sameStop: walkMeters < 30
                };
            } else {
                // Fallback just in case
                segments.push({
                    mode: 'walk',
                    from: fromStopObj.name,
                    to: toStopObj.name,
                    minutes: p.time - parents[currentRound][p.fromStop].time,
                    walkDetail: false
                });
            }
            currentStop = p.fromStop;
            // Transfers don't change the round count!

        } else {
            // It's a Bus Trip
            const routeId = p.via.split('_')[0]; 
            const routeData = timetable[routeId];
            const trip = routeData.trips.find(t => t.tripId === p.via);
            
            // Find the exact index in the 2-lap array using the time we got off
            // the stop has to match as well as the minute. two stops can share a minute, and matching
            // the time alone ended the leg at the first of them, one stop short of where the rider gets off
            const alightIdx = trip.stopTimes.findIndex((t, i) => t === p.time && routeData.stopIds[i] === currentStop);
            let boardIdx = alightIdx;
            while (boardIdx >= 0 && routeData.stopIds[boardIdx] !== p.boardStop) {
                boardIdx--;
            }

            const legStops = routeData.stopIds.slice(boardIdx, alightIdx + 1).map(id => stopById[id]);
            const boardTime = trip.stopTimes[boardIdx];
            const alightTime = trip.stopTimes[alightIdx];
            
            // The time we arrived at this pole from the previous round
            const arrivalAtPole = parents[currentRound - 1]?.[p.boardStop]?.time || startMin;

            segments.push({
                mode: routeId,
                boardStop: stopById[p.boardStop].name,
                alightStop: stopById[currentStop].name,
                stops: legStops,
                //the minute this bus reaches each of those stops. a rider who says they are already on
                //the bus somewhere along the leg is timed from the stop they are at, not from boarding
                stopTimes: trip.stopTimes.slice(boardIdx, alightIdx + 1),
                //which run of the bus this is, so the trip screen can find when this same bus reaches
                //a different stop if the rider would rather catch it there
                tripId: p.via,
                departsAtMin: boardTime,
                departsAt: minutesToClockString(boardTime), // Formatted string for UI
                waitMin: Math.max(0, boardTime - arrivalAtPole), // Wait at the pole
                minutes: alightTime - boardTime // Duration of the bus ride
            });

            currentStop = p.boardStop;
            currentRound--; // We stepped off a bus, drop down a round
        }
    }
    
    // Reverse it so it reads from Origin -> Destination
    return segments.reverse();
};