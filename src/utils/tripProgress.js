import { distanceMeters, nodeKey } from './navigation'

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

// How close counts as arrived. Deliberately tight, because the radius grows below to
// whatever the device can actually resolve.
export const ARRIVE_RADIUS_M = 15

// ...but never wider than this. Past about 35m an "arrival" starts firing while the rider
// is still a building away, and on a dense downtown leg it would trip on the wrong stop.
export const ARRIVE_RADIUS_MAX_M = 35

// A rider must have genuinely moved on from wherever the last advance happened. Without
// this the effect re-runs on the new segment index and, if the next endpoint is also close
// by, consumes it from the very same GPS fix - which is how one fix used to skip two legs.
export const MIN_TRAVEL_BETWEEN_ADVANCES_M = 40

// Consecutive in-range fixes required before advancing. One stray fix is common; two in a
// row at the same place is a rider actually standing there.
export const DWELL_SAMPLES = 2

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

    if (travelled < MIN_TRAVEL_BETWEEN_ADVANCES_M) return stay(0, anchor)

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
