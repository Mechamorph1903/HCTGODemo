import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { doc, onSnapshot } from 'firebase/firestore'
import { db } from '@/data/firebase'
import { useTransitData } from './TransitDataContext'
import { useServiceStatus } from './ServiceStatusContext'
import { firstBusOn, routeDayEnd } from '@/utils/schedule'

// Positions come from Firestore now, not from ArcGIS directly.
//
// Every phone used to poll the City of Hattiesburg's server itself, which made the load we put
// on them our device count times our poll rate — for twelve buses whose positions are identical
// for every rider. A scheduled function (pollBusPositions) now fetches on everyone's behalf and
// writes this one document; this file just listens. Nothing polls, so there is no interval and
// no request floor to enforce any more, and the feed URL no longer ships inside the app.
const LIVE_DOC = 'liveBuses/current'

// Keep tracking a little either side of the timetable so a bus finishing its last loop, or
// pulling out slightly early, doesn't vanish off the map.
const SERVICE_SLACK_MIN = 15

// How often the service window is re-checked. This is a local clock tick, not a network call —
// without it a rider who opened the app at 6:25am would never start polling at 6:30.
const CLOCK_TICK_MS = 60000

// Positions older than this are not drawn. The poller is now a single point of failure for every
// rider, and a dead poller looks exactly like buses that have stopped moving — so staleness is
// checked rather than assumed away. It writes a heartbeat every 60s even when nothing has moved,
// so silence past this really does mean something is wrong.
const STALE_AFTER_MS = 150000

// How long the map is given to show a bus before the rider is told it is not going to. long enough
// for a slow connection to deliver the first update, short enough that nobody is left staring at an
// empty map wondering whether the app is broken
const LIVE_GRACE_MS = 45000

// 'off' outside service hours or under a halt, when no bus is expected. 'unavailable' when one is
// expected and none is coming through - the trackers are down, the poller has stopped, or the bus
// list the positions are matched against is missing
export type LiveState = 'off' | 'loading' | 'live' | 'unavailable'

type BusPositionsValue = {
  positions: any[]
  subscribe: () => () => void
  liveState: LiveState
  retry: () => void
}

const BusPositionsContext = createContext<BusPositionsValue>({
  positions: [],
  subscribe: () => () => {},
  liveState: 'off',
  retry: () => {},
})

// Screens read `attributes.created_user` and `geometry.x/y`, and estimateBusETA reads
// `.geometry.y` — so the stored map is reshaped back into the exact feature shape the ArcGIS feed
// used to hand over. That keeps this swap contained to this one file: no screen changes.
const toFeatures = (data: any): any[] => {
  if (!data?.buses) return []

  const updatedAt = data.updatedAt?.toMillis?.()
  if (updatedAt && Date.now() - updatedAt > STALE_AFTER_MS) return []

  return Object.entries<any>(data.buses).map(([trackerName, position]) => ({
    attributes: { created_user: trackerName },
    // x is longitude and y is latitude, the way the feed had it
    geometry: { x: position.lng, y: position.lat },
  }))
}

// There is no point listening for buses when none are out. When they are comes from the routes
// themselves - each route's days and that day's runs (see utils/schedule.js) - so a route set to
// run on Saturdays gets live buses on Saturdays with nothing changed here. The bus poller
// (pollBusPositions in the admin's functions) uses the same rules to decide when to fetch, so
// the phone listens exactly when there is something to hear.
const isWithinServiceHours = (routes: any[]) => {
  // Routes haven't loaded yet, so the window is unknown. Staying quiet for the moment it takes
  // the cache to answer is better than polling on a guess.
  if (!routes.length) return false

  const now = new Date()
  const day = now.getDay()
  const active = routes.filter((r: any) => r.isActive !== false && !r.outOfService)

  // widest window across the routes running today, so a route with unusual hours is still covered
  const start = firstBusOn(active, day)
  if (start == null) return false
  const end = Math.max(...active.map((r: any) => routeDayEnd(r, day)))

  const minutes = now.getHours() * 60 + now.getMinutes()
  return minutes >= start - SERVICE_SLACK_MIN && minutes <= end + SERVICE_SLACK_MIN
}

export function BusPositionsProvider({ children }: { children: React.ReactNode }) {
  const { routes, busDocs, refresh } = useTransitData()
  //a halt from dispatch means no buses, whatever the trackers say. a bus driving back to the depot
  //under a banner that says nothing is running would be a contradiction, and every update it
  //produced would be a read nobody needed
  const { halted } = useServiceStatus()
  const [positions, setPositions] = useState<any[]>([])
  const [subscriberCount, setSubscriberCount] = useState(0)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  const [clockTick, setClockTick] = useState(0)
  // set once the listener has had LIVE_GRACE_MS to deliver, and cleared whenever it restarts
  const [graceOver, setGraceOver] = useState(false)
  const [listenFailed, setListenFailed] = useState(false)
  // bumped by retry, which tears the listener down and attaches a fresh one
  const [attempt, setAttempt] = useState(0)

  // Screens register themselves through useLiveBuses. The provider sits at the app root, so
  // without this a rider reading Alerts or sitting in Settings — neither of which draws a bus —
  // would hold a listener open and pay a read for every update they never see.
  const subscribe = useCallback(() => {
    setSubscriberCount((c) => c + 1)
    return () => setSubscriberCount((c) => Math.max(0, c - 1))
  }, [])

  // Detach while the app is backgrounded. A listener left attached keeps receiving updates and
  // billing for them, and a phone in a pocket is exactly where a trip spends most of its time.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active')
    })
    return () => sub.remove()
  }, [])

  useEffect(() => {
    const t = setInterval(() => setClockTick((c) => c + 1), CLOCK_TICK_MS)
    return () => clearInterval(t)
  }, [])

  const inService = useMemo(
    () => isWithinServiceHours(routes),
    // clockTick is the point: it re-evaluates the window as the day moves
    [routes, clockTick]
  )

  // Same three conditions as before, but they now gate a listener rather than a request. That
  // still matters: an attached listener bills a read for every update, so a rider sitting on a
  // screen that draws no buses should not be holding one open.
  const shouldWatch = appActive && subscriberCount > 0 && inService && !halted

  useEffect(() => {
    if (!shouldWatch) return
    setGraceOver(false)
    setListenFailed(false)
    const grace = setTimeout(() => setGraceOver(true), LIVE_GRACE_MS)

    const unsubscribe = onSnapshot(
      doc(db, ...(LIVE_DOC.split('/') as [string, string])),
      (snap) => { setListenFailed(false); setPositions(toFeatures(snap.data())) },
      (err) => { console.error('live bus positions:', err); setListenFailed(true) }
    )

    return () => { clearTimeout(grace); unsubscribe() }
  }, [shouldWatch, attempt])

  // the "try again" on the notice. a fresh listener, and the bus list read again if it is missing,
  // since without it no position can be matched to a route and nothing is drawn. only on a tap -
  // the full refresh is two hundred reads, which is not something to do on a timer
  const retry = useCallback(() => {
    setAttempt((a) => a + 1)
    if (!busDocs.length) refresh()
  }, [busDocs.length, refresh])

  // Derived rather than cleared in an effect. Outside service hours there are no buses to show,
  // and computing it here means there is never a frame where last night's positions are still
  // drawn at whatever stop each bus parked on.
  const visiblePositions = inService && !halted ? positions : []

  // whether the rider should be told live locations are missing. said plainly rather than left to
  // an empty map, because to someone who does not know the app an empty map looks like no buses
  // are running - when the timetable times on screen are still good
  const liveState: LiveState = useMemo(() => {
    if (!inService || halted) return 'off'
    const nothingToDraw = !visiblePositions.length || !busDocs.length
    if (listenFailed || (graceOver && nothingToDraw)) return 'unavailable'
    return nothingToDraw ? 'loading' : 'live'
  }, [inService, halted, visiblePositions, busDocs.length, listenFailed, graceOver])

  const value = useMemo(
    () => ({ positions: visiblePositions, subscribe, liveState, retry }),
    [visiblePositions, subscribe, liveState, retry]
  )

  return (
    <BusPositionsContext.Provider value={value}>
      {children}
    </BusPositionsContext.Provider>
  )
}

// Same call signature as before — screens still just read an array — but mounting one now also
// tells the provider that somebody is actually looking at buses.
export const useLiveBuses = () => {
  const { positions, subscribe } = useContext(BusPositionsContext)
  useEffect(() => subscribe(), [subscribe])
  return positions
}

// for the notice. does not subscribe on its own: it only means something on a screen that is
// already showing buses, and that screen's useLiveBuses is what keeps the listener open
export const useLiveState = () => {
  const { liveState, retry } = useContext(BusPositionsContext)
  return { liveState, retry }
}
