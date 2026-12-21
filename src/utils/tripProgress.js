import { distanceMeters, nodeKey, metersToWalkMinutes } from './navigation'

// Deciding when a rider has finished one leg of a trip and started the next.
//
// This lived inside a useEffect in trip.tsx, tangled up with two refs and three pieces of
// state, which made it the hardest logic in the app to reason about and the only place that
// produced real navigation bugs - a trip that froze on start, and a leg that got skipped
// twice from a single GPS fix. None of that is React's problem: given a position, a target
// and what happened last time, whether to advance is an ordinary decision.
//
// Pulled out here it takes plain numbers and returns plain numbers, so every one of those
// failure modes is a test rather than a bus ride.

// How close counts as arrived at the end of a walk, growing below to whatever the device can
// actually resolve.
//
//it was 15m, up to 35m. riders standing at their stop were left on "walking": the walk ends where
//the directions line does, which is on the road rather than at the pole, and a pole placed a little
//off adds to that. arriving early only switches the card to waiting for the bus, which a rider at
//the stop wants anyway, so being generous here costs little. bus rides end by their own measure in
//rideTracker, not by this
export const ARRIVE_RADIUS_M = 25

// ...but never wider than this. Much past 50m an "arrival" fires while the rider is still a building
// or two away.
export const ARRIVE_RADIUS_MAX_M = 50

// A rider must have genuinely moved on from wherever the last advance happened. Without
// this the effect re-runs on the new segment index and, if the next endpoint is also close
// by, consumes it from the very same GPS fix - which is how one fix used to skip two legs.
export const MIN_TRAVEL_BETWEEN_ADVANCES_M = 40

//...or half the way to the next target, when that is nearer. a transfer stop across the road is
//only 20m from where the rider got off, so a fixed 40m held them on "walking" until they had gone
//past it. half the way still asks for a real move towards it, and a stop at the same pole asks for
//none, which is right: there is no walk to make
export const minTravelFor = (anchor, target) =>
    Math.min(
        MIN_TRAVEL_BETWEEN_ADVANCES_M,
        distanceMeters(anchor[0], anchor[1], target.lat, target.lng) / 2
    )

// Consecutive in-range fixes required before advancing. One stray fix is common; two in a
// row at the same place is a rider actually standing there.
export const DWELL_SAMPLES = 2

//the phone only reports a new position once the rider has moved a few metres, so a rider who
//walked up to the stop and stood still never sent the second fix, and the walk never ended. after
//this long with one in-range fix and nothing new, the trip screen counts the same position again:
//still being there is the evidence the second fix was meant to give
export const DWELL_RECHECK_MS = 4000

// How far the rider moves before an unstarted trip is replanned. Planning runs Dijkstra
// three times and fetches walking directions, so it must not run on GPS drift.
export const REPLAN_DISTANCE_M = 150

// Where a leg ends: the end of the drawn walking line, or the stop the rider gets off at.
// Returns null when the segment cannot be resolved, which the caller must treat as "do
// nothing" rather than as "not arrived" - they are different, and conflating them would
// advance a rider past a leg the app cannot currently locate.
export const segmentTarget = (segment, stopLookup) => {
    if (!segment) return null

    if (segment.mode === 'walk') {
        const coords = segment.geometry?.coordinates
        if (!coords?.length) return null
        const last = coords[coords.length - 1]
        // the drawn line is [lng, lat]; everything else here is [lat, lng]
        return { lat: last[1], lng: last[0] }
    }

    const alightStop = stopLookup[nodeKey(segment.mode, segment.alightStop)]
    if (!alightStop) return null

    return { lat: alightStop.coords[0], lng: alightStop.coords[1] }
}

// Arrival tolerance for the fix in hand. A phone reporting 30m of accuracy cannot prove the
// rider is within 15m of anything, so holding the radius at 15m would simply never advance
// under trees or between tall buildings. It widens to what the device can resolve, and no
// further.
export const arrivalRadius = (accuracy) =>
    Math.min(Math.max(ARRIVE_RADIUS_M, accuracy ?? 0), ARRIVE_RADIUS_MAX_M)

// The whole decision, as one pure step.
//
// `position` and `anchor` are [lat, lng]; `target` is what segmentTarget returned;
// `inRangeCount` is how many consecutive in-range fixes have already been seen. Returns the
// next values for both pieces of carried state alongside the verdict, so the caller only
// ever assigns what it is given and never has to work out which guard reset what.
export const evaluateAdvance = ({ position, target, anchor, accuracy, inRangeCount }) => {
    const stay = (count, keptAnchor) => ({
        advance: false,
        inRangeCount: count,
        anchor: keptAnchor,
    })

    if (!position || !target) return stay(inRangeCount, anchor)

    // guard 1 - has the rider actually moved on since the last advance? no anchor means
    // this is the first leg, and Infinity lets it through
    const travelled = anchor
        ? distanceMeters(position[0], position[1], anchor[0], anchor[1])
        : Infinity

    if (anchor && travelled < minTravelFor(anchor, target)) return stay(0, anchor)

    // guard 2 - are they within the tolerance this fix can actually support?
    const distance = distanceMeters(position[0], position[1], target.lat, target.lng)
    if (distance > arrivalRadius(accuracy)) return stay(0, anchor)

    // guard 3 - hold for a couple of samples so one bad fix cannot skip a leg
    const next = inRangeCount + 1
    if (next < DWELL_SAMPLES) return stay(next, anchor)

    // advancing re-anchors here, which is what arms guard 1 against the next leg
    return {
        advance: true,
        inRangeCount: 0,
        anchor: [position[0], position[1]],
    }
}

// When the rider actually boards, this leg's arrival re-anchors on that moment.
//
// The plan assumed the scheduled bus. A rider who got on earlier - a driver radioed ahead and the
// connecting bus held for them, or an earlier bus came along - or later than planned should be
// told when THEY will get off, not when the planned bus would have got them there. Boarding is
// taken from the "I'm on the bus" tap or from the phone moving at road speed, whichever comes
// first.
//
// Only this leg is re-timed. Anything after it is a connection to another scheduled bus, which
// the timetable still decides.
//
// Returns the arrival as minutes of the day, and how much earlier than planned that is (negative
// when later). Null until the rider has boarded.
export const liveLegArrival = (boardedAtMs, segment) => {
    if (!boardedAtMs || !segment || !Number.isFinite(segment.minutes)) return null

    const boarded = new Date(boardedAtMs)
    const boardedMin = boarded.getHours() * 60 + boarded.getMinutes() + boarded.getSeconds() / 60
    const arriveMin = boardedMin + segment.minutes

    if (!Number.isFinite(segment.departsAtMin)) return { arriveMin, earlyBy: 0 }

    // the difference folded into +-12 hours, so a plan that ran past midnight still compares
    // against the same evening rather than a whole day apart
    const plannedArriveMin = segment.departsAtMin + segment.minutes
    const diff = plannedArriveMin - arriveMin
    const earlyBy = Math.round((((diff % 1440) + 1440 + 720) % 1440) - 720)

    return { arriveMin, earlyBy }
}

// What the rider should be told about the bus they are on, if anything, as this fix comes in.
//
// Each moment is said once, which is what `said` remembers. A stop going by is only spoken, for
// someone using a screen reader the way the bus's own announcements would be. The last two are the
// ones that matter to everybody, so they also buzz the phone.
export const rideAlertFor = ({ leg, stopsRemaining, atAlight, alightStop, nextStop }, said) => {
    let alert = null

    if (atAlight) {
        alert = {
            key: `${leg}:off`,
            notify: true,
            title: 'Get off here',
            body: alightStop,
            spoken: `Get off here. This is ${alightStop}.`,
        }
    } else if (stopsRemaining === 1) {
        alert = {
            key: `${leg}:last`,
            notify: true,
            title: 'Your stop is next',
            body: `Get ready to get off at ${alightStop}.`,
            spoken: `Your stop is next. Get ready to get off at ${alightStop}.`,
        }
    } else if (stopsRemaining > 1 && nextStop) {
        alert = {
            key: `${leg}:${stopsRemaining}`,
            notify: false,
            spoken: `Next stop, ${nextStop}. ${stopsRemaining} stops to go.`,
        }
    }

    return alert && !said.has(alert.key) ? alert : null
}

// How many minutes out the rider is told their bus is coming, largest first. Change these to
// move the alerts; each one is said once per bus. 5 gives someone still walking time to hurry,
// 2 is the "get up, it's here" one for someone already waiting.
export const BUS_APPROACH_ALERT_MIN = [5, 2]

// What the rider should be told about the bus they are waiting for, if anything.
//
// Only the closest mark the bus has reached is said. A rider who starts a trip with the bus 1
// minute away hears the 2 minute alert once, not 5 and then 2 back to back, and once the 2 has
// been said the 5 can never come after it, because 2 is always the closest mark from then on.
//
// A wrapped estimate is left alone. It means the nearest bus has already gone by and the number is
// a guess at the next loop from the timetable, which is not worth buzzing a phone over.
export const busApproachAlertFor = ({ leg, minutesAway, wrapped, routeName, boardStop }, said) => {
    if (!Number.isFinite(minutesAway) || wrapped) return null

    const reached = BUS_APPROACH_ALERT_MIN.filter((mark) => minutesAway <= mark)
    if (!reached.length) return null
    const mark = Math.min(...reached)

    const key = `${leg}:bus:${mark}`
    if (said.has(key)) return null

    const when = minutesAway <= 1 ? 'about a minute' : `about ${minutesAway} minutes`
    return {
        key,
        notify: true,
        title: `${routeName} is ${when} away`,
        body: `Be ready at ${boardStop}.`,
        spoken: `The ${routeName} is ${when} from ${boardStop}.`,
    }
}

// The bus leg the rider is about to catch, if they are about to catch one.
//
// Waiting at the stop, that is the leg they are on. Still walking to it, it is the leg after the
// walk, so the heads up reaches someone who could still hurry. Once aboard there is nothing to wait
// for, and a walk to the destination has no bus after it.
export const upcomingBoarding = (segments, index, riding) => {
    const current = segments?.[index]
    if (!current) return null
    if (current.mode !== 'walk') return riding ? null : current
    const next = segments[index + 1]
    return next && next.mode !== 'walk' ? next : null
}

// Where a rider who got on before telling the app is timed from: a stop on the ride, and the moment
// the bus was there.
//
// Nobody knows when they boarded, but the timetable knows how long the bus takes from any stop to
// the one they get off at. So the clock is set each time the ride passes a stop, and the arrival is
// that moment plus the timetable minutes still to go. Re-setting it at every stop is what lets a bus
// stuck at a light, or running ahead, show up in the time.
//
// The first fix can land anywhere between two stops. Calling that "at the stop just behind" would
// count the part of the hop already done twice, so the clock is set back by that share of the hop,
// measured by distance along the line.
//
// `passed` is rideProgress's count of stops behind the rider. `stopMeters` is where each stop sits
// along the ride and `stopTimes` the timetable minute at each. `previous` is what this returned
// last time, or null. Returns null until there is enough to go on.
export const midRideAnchor = (previous, { passed, meters, stopMeters, stopTimes, atMs }) => {
    if (!stopTimes?.length || !stopMeters?.length || stopTimes.length !== stopMeters.length) return previous
    if (!(passed >= 1) || !Number.isFinite(atMs)) return previous

    const stop = Math.min(passed, stopTimes.length) - 1
    // a stop already used, or one behind it, changes nothing - the clock only moves forward
    if (previous && stop <= previous.stop) return previous

    if (previous || stop >= stopTimes.length - 1) return { stop, atMs }

    // the first fix: back the clock up by how far into the next hop the rider already is
    const span = stopMeters[stop + 1] - stopMeters[stop]
    const share = span > 0 ? Math.min(1, Math.max(0, (meters - stopMeters[stop]) / span)) : 0
    const hopMin = stopTimes[stop + 1] - stopTimes[stop]
    return { stop, atMs: atMs - share * hopMin * 60000 }
}

// The arrival that anchor gives, in the same shape liveLegArrival returns. There is no early or
// late figure: without knowing which run of the bus this is, there is nothing to compare against.
export const anchoredArrival = (anchor, stopTimes) => {
    if (!anchor || !stopTimes?.length) return null
    const at = new Date(anchor.atMs)
    const atMin = at.getHours() * 60 + at.getMinutes() + at.getSeconds() / 60
    return { arriveMin: atMin + stopTimes[stopTimes.length - 1] - stopTimes[anchor.stop], earlyBy: 0 }
}

// Catching the same bus somewhere else.
//
// The plan picks one stop to board at, but a rider on the way there may see one closer, or one with a
// bench, or would simply rather walk back a stop. Any stop the same run of the bus reaches before the
// rider's stop will do, and because it is the same bus, the rest of the trip does not move.
//
// A stop on the same street going the other way is a different stop on a different part of the loop,
// so it never comes up here unless the bus really does go round to it first - and then the cap below
// keeps out a ride most of the way round the loop just to start from across the road.

// How much earlier than the planned stop the same bus can be caught. Walking back a stop or two is
// worth offering; boarding half a loop earlier is not.
export const REBOARD_MAX_EARLIER_MIN = 10

// Where this ride sits in the timetable: the route's stop list and the run of the bus, and the place
// in that list where the rider gets off. Null when the ride cannot be found, which a plan from before
// rides carried their run looks like.
const locateRide = (segment, timetable) => {
    const route = timetable?.[segment?.mode]
    const trip = route?.trips?.find((t) => t.tripId === segment?.tripId)
    const times = segment?.stopTimes
    if (!trip || !times?.length) return null

    const alightId = segment.stops?.[segment.stops.length - 1]?.id
    const alightTime = times[times.length - 1]
    // the stop alone is not enough on a two-lap list; the time says which pass it is
    const alightIdx = route.stopIds.findIndex((id, i) => id === alightId && trip.stopTimes[i] === alightTime)
    return alightIdx > 0 ? { route, trip, alightIdx } : null
}

// Every stop within `maxMeters` of the rider where this same bus can be caught, nearest first.
// `catchable` says whether walking there gets the rider in before the bus. Stops it would leave before
// they arrive are still listed, so the rider can see why they are no good.
export const reboardChoices = ({ segment, timetable, stopsById, position, nowMin, maxMeters }) => {
    if (!position) return []
    const found = locateRide(segment, timetable)
    if (!found) return []
    const { route, trip, alightIdx } = found

    const boardId = segment.stops[0]?.id
    const lap = route.stopIds.length / 2
    const seen = new Set([route.stopIds[alightIdx]])
    const choices = []

    // backwards from the stop before the rider's, no further than one time round the loop. the first
    // time a stop turns up is the pass just before the rider gets off, which is the one that counts
    for (let i = alightIdx - 1; i >= 0 && i > alightIdx - lap; i--) {
        const id = route.stopIds[i]
        if (seen.has(id)) continue
        seen.add(id)
        if (id === boardId) continue

        const busAtMin = trip.stopTimes[i]
        if (!Number.isFinite(busAtMin) || busAtMin < segment.departsAtMin - REBOARD_MAX_EARLIER_MIN) continue

        const stop = stopsById[id]
        if (!stop) continue
        const meters = distanceMeters(position[0], position[1], stop.coords[0], stop.coords[1])
        if (meters > maxMeters) continue

        const walkMin = Math.max(1, Math.ceil(metersToWalkMinutes(meters)))
        choices.push({
            stopId: id,
            index: i,
            name: stop.name,
            coords: stop.coords,
            meters,
            walkMin,
            busAtMin,
            catchable: nowMin + walkMin <= busAtMin,
        })
    }

    return choices.sort((a, b) => a.meters - b.meters)
}

// The ride rebuilt to start at the chosen stop: the same bus to the same stop, so only where it
// starts, when, and the stops along it change. The drawn line is left for the caller to redo.
// `readyAtMin` is when the rider will be at the new stop, for the wait shown on the trip.
export const reboardSegment = (segment, timetable, stopsById, choice, readyAtMin) => {
    const found = locateRide(segment, timetable)
    if (!found || !(choice?.index < found.alightIdx)) return null
    const { route, trip, alightIdx } = found

    const ids = route.stopIds.slice(choice.index, alightIdx + 1)
    const stops = ids.map((id) => stopsById[id])
    if (stops.some((s) => !s)) return null
    const stopTimes = trip.stopTimes.slice(choice.index, alightIdx + 1)

    return {
        ...segment,
        boardStop: choice.name,
        stops,
        stopTimes,
        departsAtMin: stopTimes[0],
        minutes: stopTimes[stopTimes.length - 1] - stopTimes[0],
        waitMin: Math.max(0, Math.round(stopTimes[0] - readyAtMin)),
        coords: undefined,
        stopMeters: undefined,
    }
}
