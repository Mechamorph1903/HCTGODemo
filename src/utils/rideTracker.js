import { distanceMeters } from './navigation'

//where the rider is on a bus ride, measured along the line the bus drives.
//
//asking "which stop am I nearest to" gets a ride wrong in two ways. the nearest stop changes at
//the halfway point between two stops, so the app said get off while the bus was still half a hop
//away. and on a street a route drives twice, the nearest stop can be the one on the other pass.
//so the ride is one number instead: metres travelled from the boarding stop. a stop is crossed off
//the moment that number reaches it, and the number only ever goes forward

//a stop counts as crossed when the rider is level with it, give or take the length of a bus
export const CROSS_MARGIN_M = 12
//how close to the alighting stop "get off here" appears: about when the bus starts pulling in
export const GET_OFF_M = 45
//how close counts as having arrived, which is what moves the trip on to its next leg
export const ARRIVED_M = 20
//fixes this vague could put the rider on the wrong side of a stop, so they move nothing
export const MAX_TRUSTED_ACCURACY_M = 65
//further than this from the line and the rider is not on this bus, or the bus is on a detour
export const OFF_LINE_M = 50
//the most a fix can move the rider forward is what a bus could really have covered since the last
//progress. this is what stops one bad fix jumping to a later pass of the same street
const MAX_BUS_SPEED_MS = 22
const FORWARD_BASE_M = 40
//gps wanders backwards too. looking a little behind keeps those fixes on this pass of the street
const BACK_SLACK_M = 30
//two places on the line this close in fit are the same to gps, and the earlier one is the right one
const PASS_TIE_M = 15

//same flat-earth scale navigation.js snaps stops with, good enough across one city
const LAT_M = 111000
const LNG_M = 94800

//the line for one ride, and how far along it each stop sits
export const buildRideTrack = (seg) => {
    const stops = seg?.stops ?? []
    if (stops.length < 2) return null

    //a route with no drawn shape falls back to joining its own stops, which is what the map draws
    const onShape = seg.coords?.length >= 2 && seg.stopMeters?.length === stops.length
    const points = onShape
        ? seg.coords.map(([lng, lat]) => ({ lat, lng }))
        : stops.map((s) => ({ lat: s.coords[0], lng: s.coords[1] }))

    const cum = [0]
    for (let i = 1; i < points.length; i++) {
        cum.push(cum[i - 1] + distanceMeters(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng))
    }
    const length = cum[cum.length - 1]
    if (!(length > 0)) return null

    //the last stop has to land exactly on the end of the line, or a ride could never finish
    const lastStop = onShape ? seg.stopMeters[stops.length - 1] : length
    const scale = lastStop > 0 ? length / lastStop : 1
    const stopMeters = onShape ? seg.stopMeters.map((m) => m * scale) : cum

    return { points, cum, length, stopMeters }
}

//the closest point of each piece of line inside [from, to], in the order the bus drives them
const hitsBetween = (track, lat, lng, from, to) => {
    const hits = []
    for (let i = 0; i < track.points.length - 1; i++) {
        const start = track.cum[i], end = track.cum[i + 1], span = end - start
        if (end < from || start > to) continue

        const a = track.points[i], b = track.points[i + 1]
        const dx = (b.lng - a.lng) * LNG_M, dy = (b.lat - a.lat) * LAT_M
        const px = (lng - a.lng) * LNG_M, py = (lat - a.lat) * LAT_M
        const len2 = dx * dx + dy * dy

        const tMin = span ? Math.max(0, (from - start) / span) : 0
        const tMax = span ? Math.min(1, (to - start) / span) : 1
        const t = Math.max(tMin, Math.min(tMax, len2 ? (px * dx + py * dy) / len2 : 0))
        hits.push({ d: Math.hypot(px - t * dx, py - t * dy), meters: start + t * span })
    }
    return hits
}

//the first time the line passes the rider, rather than the closest. a street driven out and back
//fits both passes about equally, and the bus always reaches the earlier one first
const firstPass = (hits) => {
    if (!hits.length) return null
    const limit = Math.min(...hits.map((h) => h.d)) + PASS_TIE_M
    let pick = null
    for (const hit of hits) {
        if (hit.d <= limit) {
            if (!pick || hit.d < pick.d) pick = hit
        } else if (pick) {
            break
        }
    }
    return pick
}

//one gps fix in, the rider's new place on the ride out. `previous` is what this returned last time,
//or null when the ride has just begun. plain values both ways so every case is a test, not a bus ride
export const stepRide = (track, previous, { position, accuracy, atMs }) => {
    const state = previous ?? { track, meters: 0, movedAt: atMs, arrivalFixes: 0, onLine: true, started: false }
    if (!track || !position) return state
    if ((accuracy ?? 0) > MAX_TRUSTED_ACCURACY_M) return state

    //the first fix can land anywhere on the ride, since the rider may open the trip once aboard
    const elapsedS = Math.max(0, (atMs - state.movedAt) / 1000)
    const reach = FORWARD_BASE_M + (accuracy ?? 0) + MAX_BUS_SPEED_MS * elapsedS
    const from = state.started ? state.meters - BACK_SLACK_M : 0
    const to = state.started ? state.meters + reach : track.length

    const pick = firstPass(hitsBetween(track, position[0], position[1], from, to))
    const nearEnd = track.length - state.meters <= GET_OFF_M

    if (!pick || pick.d > Math.max(OFF_LINE_M, (accuracy ?? 0) * 1.5)) {
        //walking away from the last stop is getting off, even if the bus pulled up a little short
        return { ...state, onLine: false, arrivalFixes: nearEnd ? state.arrivalFixes + 1 : 0 }
    }

    const meters = Math.max(state.meters, pick.meters)
    return {
        track,
        meters,
        //only forward progress resets the clock, so a long wait at a light still lets the reach grow
        movedAt: meters > state.meters ? atMs : state.movedAt,
        arrivalFixes: track.length - meters <= ARRIVED_M ? state.arrivalFixes + 1 : 0,
        onLine: true,
        started: true,
    }
}

//what that place means to the rider. `passed` is how many of the ride's stops are behind them,
//counting the one they boarded at
export const rideProgress = (track, state) => {
    const meters = state?.meters ?? 0
    const passed = track.stopMeters.filter((m) => meters >= m - CROSS_MARGIN_M).length
    const remaining = track.length - meters
    return {
        passed,
        stopsRemaining: track.stopMeters.length - passed,
        remaining,
        atAlight: remaining <= GET_OFF_M,
    }
}
