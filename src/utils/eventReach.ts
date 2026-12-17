import { distanceMeters, metersToWalkMinutes, MAX_WALK_METERS } from './navigation'

// Can a rider take the bus to this event and home again?
//
// This is the reason events are in a transit app at all: a calendar site lists what is on, but
// cannot tell anyone that a 7:30 PM show is after the last bus. Buses run weekdays only, roughly
// 6 AM to 6:30 PM, so about half of what is on in Hattiesburg is out of reach - and saying so is
// more useful than leaving the rider to find out at the stop.
//
// Worked out on the phone rather than in the morning sync, because the phone knows today's routes:
// a route suspended this afternoon changes the answer, and the synced list would not know.

export type ReachKind = 'both' | 'there' | 'none' | 'unknown'
export type Reach = { kind: ReachKind, label: string }

//a rider has to have been carried somewhere before they can arrive, so an event starting the
//moment the first bus leaves is not one they can reach by it
const FIRST_RIDE_MIN = 10
//arriving up to this long before an event starts still counts as getting there by bus. much more
//than that is standing outside in the dark waiting for the doors
const EARLY_ARRIVAL_OK_MIN = 30

//the stops a bus really calls at today: active routes, not suspended, minus skipped stops
export const servedStopsOf = (routes: any[], allStops: any[]) => {
  const running = new Map(routes
    .filter((r: any) => r.isActive !== false && !r.outOfService)
    .map((r: any) => [r.id, new Set(r.skippedStops || [])]))
  return allStops.filter((s: any) => running.has(s.routeId) && !running.get(s.routeId)!.has(s.id))
}

export const eventReach = (event: any, servedStops: any[], firstBusMin: number, lastBusMin: number): Reach => {
  //read as a calendar date, so no timezone can move it onto the day before
  const [y, m, d] = String(event.date).split('-').map(Number)
  const day = new Date(y, m - 1, d).getDay()
  if (day === 0 || day === 6) return { kind: 'none', label: 'No weekend buses' }

  //all day, or running over several days: the rider picks when to go, so only the place matters
  const flexible = event.allDay || event.endDate !== event.date

  //the clock first, since it needs no map: a 7:30 PM show is past the last bus wherever it is
  if (!flexible && (event.startMin < firstBusMin + FIRST_RIDE_MIN || event.startMin > lastBusMin + EARLY_ARRIVAL_OK_MIN)) {
    return { kind: 'none', label: 'No bus at that time' }
  }

  //the venue could not be put on the map, so there is no walk to measure. the clock can still
  //say one thing: an event ending after the last bus has no ride home from anywhere
  if (!event.coords) {
    if (!flexible && event.endMin > lastBusMin) return { kind: 'there', label: 'No bus home' }
    return { kind: 'unknown', label: 'Check the bus' }
  }

  let nearest = Infinity
  for (const stop of servedStops) {
    const metres = distanceMeters(event.coords[0], event.coords[1], stop.coords[0], stop.coords[1])
    if (metres < nearest) nearest = metres
  }
  //the same walking limit the trip planner holds every trip to
  if (nearest > MAX_WALK_METERS) return { kind: 'none', label: 'No stop nearby' }

  const walk = Math.ceil(metersToWalkMinutes(nearest))
  const both: Reach = { kind: 'both', label: 'Bus there and back' }

  if (flexible) return both

  const canArrive = event.startMin >= firstBusMin + FIRST_RIDE_MIN + walk
    && event.startMin <= lastBusMin + walk + EARLY_ARRIVAL_OK_MIN
  if (!canArrive) return { kind: 'none', label: 'No bus at that time' }

  //home means walking back to the stop and catching a bus before the last one has gone
  const canLeave = event.endMin + walk <= lastBusMin
  return canLeave ? both : { kind: 'there', label: 'No bus home' }
}
