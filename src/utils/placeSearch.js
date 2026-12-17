import { distanceMeters, geocodeAddress } from './navigation'

//Searching the app's own directory before asking mapbox.
//
//every suggestion mapbox gives back is part of a billed search session, and most of what riders
//type is a place, not an address - "walmart", "forrest general", "usm". the places directory staff
//publish from the dashboard already holds those, with coordinates, on the phone. so by default
//only the directory and the bus stops are searched, and mapbox is asked only when the rider says
//the place is not there ("Not listed? Search all addresses"), or the text starts with a house
//number and so cannot be in the directory at all.
//
//this was "mapbox whenever the directory has fewer than three matches", which still bought a
//session for most short or misspelled searches. asking the rider first costs one tap on the
//rare search that needs it, and nothing on the rest.
//
//a local result also skips mapbox's second call: picking it needs no retrieve, the coordinates
//came with it

//rows in the list, whichever source they came from
export const MAX_SUGGESTIONS = 6

//lowercase, no accents, no apostrophes or dots, everything else a single space. "McDonald's" and
//"mcdonalds" and "Mc Donald's" are then one search, which is how people actually type
export const normalise = (text) =>
	String(text ?? '')
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/['’`.]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()

//"1201 hardy st" is an address. none of the directory is, so it goes straight to mapbox
export const looksLikeAddress = (query) => /^\s*\d+\s+\S/.test(String(query ?? ''))

const startsAWord = (words, token) => words.some((w) => w.startsWith(token))

//how well a name (and its address) answers what was typed. 0 is no match at all.
//every word typed has to begin a word somewhere, so "walmart hardy" finds the walmart on hardy st
//and not the one on highway 98 - that is how a rider tells two of the same chain apart
export const scoreMatch = (name, address, query) => {
	const q = normalise(query)
	const n = normalise(name)
	if (!q || !n) return 0
	if (n === q) return 100
	if (n.startsWith(q)) return 80

	const tokens = q.split(' ')
	const nameWords = n.split(' ')
	if (tokens.every((t) => startsAWord(nameWords, t))) return 60

	//the name has to carry the first word. without that, typing "hardy" offered every business with
	//an address on hardy st ahead of the street itself, which is what mapbox is better at
	const addressWords = normalise(address).split(' ')
	if (startsAWord(nameWords, tokens[0]) && tokens.every((t) => startsAWord(nameWords, t) || startsAWord(addressWords, t))) return 40

	return 0
}

const miles = (meters) => {
	const mi = meters / 1609.34
	return mi < 0.1 ? 'under 0.1 mi' : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`
}

//the second line of a result. for a chain this line is the whole point - there are sixteen subways
//in the directory and the name alone cannot say which is meant. the address says it best; a place
//with none is placed by the stop nearest it, which every rider of the system already knows by name
const describe = (address, coords, stops, distance) => {
	let where = address
	if (!where && stops.length) {
		let best = null
		let bestMeters = Infinity
		for (const s of stops) {
			const m = distanceMeters(coords[0], coords[1], s.coords[0], s.coords[1])
			if (m < bestMeters) { bestMeters = m; best = s }
		}
		if (best && bestMeters < 800) where = `Near ${best.name} stop`
	}
	const away = distance == null ? '' : miles(distance)
	return [where, away].filter(Boolean).join(' · ')
}

//pure, so it can be tested without a phone. near is where the rider is, when known - a tie between
//two of the same chain goes to the closer one, which is almost always the one being looked for
export const searchLocalPlaces = (query, { places = [], stops = [], near = null, limit = MAX_SUGGESTIONS } = {}) => {
	if (normalise(query).length < 2) return []
	const distanceTo = (coords) => (near ? distanceMeters(near[0], near[1], coords[0], coords[1]) : null)
	const found = []

	for (const p of places) {
		//hidden from the dashboard means hidden from search too
		if (!p || p.active === false || !Array.isArray(p.coords) || p.coords.length !== 2) continue
		const score = scoreMatch(p.name, p.address, query)
		if (score) found.push({ kind: 'place', score, item: p, distance: distanceTo(p.coords) })
	}

	//one row per pole: a stop on three routes is three documents with one name
	const seenStops = new Set()
	for (const s of stops) {
		if (!s?.name || !Array.isArray(s.coords)) continue
		const key = normalise(s.name)
		if (seenStops.has(key)) continue
		const score = scoreMatch(s.name, '', query)
		if (!score) continue
		seenStops.add(key)
		//a little behind a place of the same score: someone typing "walmart" means the shop, and the
		//stop outside it is the next row down
		found.push({ kind: 'stop', score: score - 5, item: s, distance: distanceTo(s.coords) })
	}

	found.sort((a, b) => b.score - a.score || (a.distance ?? 0) - (b.distance ?? 0))

	return found.slice(0, limit).map(({ kind, item, distance }) => ({
		local: true,
		kind,
		id: `${kind}:${item.id ?? normalise(item.name)}`,
		name: item.name,
		//same field mapbox suggestions use, so one list draws both
		full_address: kind === 'stop'
			? ['Bus stop', distance == null ? '' : miles(distance)].filter(Boolean).join(' · ')
			: describe(item.address, item.coords, stops, distance),
		address: kind === 'stop' ? '' : (item.address ?? ''),
		coords: item.coords,
	}))
}

//what a search box shows for what was typed. the directory and stops only, unless includeAddresses
//(the rider asked for every address) or the text is plainly an address. searchedAddresses says
//whether mapbox was asked, so the screen knows whether to offer it
export const findSuggestions = async (query, context, { includeAddresses = false } = {}) => {
	const address = looksLikeAddress(query)
	const local = address ? [] : searchLocalPlaces(query, context)
	if (!includeAddresses && !address) return { results: local, searchedAddresses: false }

	const remote = await geocodeAddress(query)
	return { results: [...local, ...remote].slice(0, MAX_SUGGESTIONS + local.length), searchedAddresses: true }
}
