import { useCallback, useEffect, useRef, useState, useMemo } from 'react'
import { View, Text, TextInput, ScrollView, Pressable, StyleSheet, Platform, Alert, Keyboard } from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SymbolView } from 'expo-symbols'
import MapboxGL from '@rnmapbox/maps'
import * as Location from 'expo-location'
import { useTransitData } from '@/context/TransitDataContext'
import {
  stopGrouper,
  retrievePlace, findNearestStop,
  nodeKey,
  resolveBusRoute, hydrateWalkDirections, distanceMeters,
  findStopsWithin, MAX_WALK_METERS, walkMinutesTo, timetableBuilder, buildTransfers, runRaptor, reconstructJourney, rideShapeCoords, rideStopMeters, snapRouteStops, crossesRoute,
  metersToWalkMinutes, setWalkAnchors
} from '@/utils/navigation'
import { usePlaceSearch } from '@/hooks/usePlaceSearch'
import { loadSavedPlaces, saveSavedPlaces, anchorsOf, SAVED_KINDS, SAVED_LABELS } from '@/utils/savedPlaces'
import { loadWalkTimes, saveWalkTimes } from '@/utils/walkTimeStore'
import { useExplorePlaces } from '@/hooks/useExplorePlaces'
import { minutesToClockString, servesDay, firstBusOn, todayIndex, routeDayEnd } from '@/utils/schedule'
import { useDebounce } from '@/hooks/debounce'
import { useLiveBuses } from '@/context/BusPositionsContext'
import { useTheme } from '@/hooks/use-theme'
import HelpButton from '@/components/HelpButton'
import { fonts } from '@/constants/fonts'
import TripItinerary from '@/components/TripItinerary'
import ReportLink from '@/components/ReportLink'
import { routeLabel } from '@/utils/routeNames'
import { loadRecentDestinations, saveRecentDestinations, recordDestination, recentForDisplay } from '@/utils/recentDestinations'
import { useStatus } from '@/hooks/use-status'
import { useMapStyleURL } from '@/hooks/useMapStyle'
import MapControls, { MAP_ORNAMENTS } from '@/components/MapControls'
import { subscribeToTripLocation, startTripLocationUpdates, stopTripLocationUpdates } from '@/tasks/liveLocationTask'
import {
  segmentTarget, evaluateAdvance, liveLegArrival, rideAlertFor, busApproachAlertFor, upcomingBoarding,
  midRideAnchor, anchoredArrival, reboardChoices, reboardSegment, arrivalRadius,
  ARRIVE_RADIUS_MAX_M, REPLAN_DISTANCE_M, DWELL_SAMPLES, DWELL_RECHECK_MS,
} from '@/utils/tripProgress'
import { buildRideTrack, stepRide, rideProgress } from '@/utils/rideTracker'
import { prepareTripAlerts, announce, notifyRider, clearTripAlert } from '@/utils/tripAlerts'
import { useServiceStatus } from '@/context/ServiceStatusContext'
import { setTripActive } from '@/utils/tripActive'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import DataUpdatedNotice from '@/components/DataUpdatedNotice'
import LiveBusNotice from '@/components/LiveBusNotice'
import { useThemeContext } from '@/context/ThemeContext'
import { stopLabelStyle } from '@/constants/stopLabels'
import BusChangeLabel from '@/components/BusChangeLabel'
import { cleanText, MAX_SEARCH_LENGTH } from '@/utils/cleanText'


//one of these heads the screen, a different one each time the tab is opened. the header is
//the only part of this screen with no work to do, so it is where the app gets to sound like a
//person rather than a timetable
const GREETINGS = [
  'Where to next?',
  'Where we going?',
  "What's the move?",
  'Where you headed?',
  'Going somewhere?',
  'Name the place',
]

//what heads it instead while a trip is running, a different one each trip. they have to be true for
//the whole trip, walking, waiting or riding, so none of them says the bus is here or moving
const TRIP_GREETINGS = [
  "Let's get a move on",
  'On our way',
  'On our horses',
  "Let's roll",
  'Here we go',
  "Let's get moving",
  'Saddle up',
  "And we're off",
  "Let's bounce",
  "Let's get going",
  'Giddy up',
  "Let's hit the road",
  "We're on the move",
  "Let's ride",
]

//module scope, so it carries across mounts and steps through the list in order. picking at
//random would repeat, and the same greeting twice running reads as a bug rather than a mood
let greetingIndex = Math.floor(Math.random() * GREETINGS.length)
let tripGreetingIndex = Math.floor(Math.random() * TRIP_GREETINGS.length)

export default function Trip() {
  const theme = useTheme()
  const router = useRouter()
  const status = useStatus()
  const mapStyleURL = useMapStyleURL()
  const insets = useSafeAreaInsets()
  const mapRef = useRef<MapboxGL.MapView>(null)
  const cameraRef = useRef<MapboxGL.Camera>(null)

  const { routes, allStops, busDocs } = useTransitData()
  const { isDark } = useThemeContext()
  const [userLocation, setUserLocation] = useState<number[] | null>(null)
  const [destination, setDestination] = useState('')
  const [origin, setOrigin] = useState('Current location')
  const [activeInput, setActiveInput] = useState<string | null>(null)
  //places this rider has planned to before, on this phone only - see utils/recentDestinations
  const [recentDestinations, setRecentDestinations] = useState<any[]>([])
  //home and work, on this phone only - see utils/savedPlaces
  const [savedPlaces, setSavedPlaces] = useState<{ home: any, work: any }>({ home: null, work: null })
  const destinationInputRef = useRef<TextInput>(null)
  //the published places directory, searched before mapbox - see utils/placeSearch
  const { places: directory } = useExplorePlaces()
  //what the From and To boxes suggest. HCT's places and stops, and mapbox only once the rider asks -
  //see hooks/usePlaceSearch. near is the rider, so of two walmarts the closer one leads
  const finder = usePlaceSearch(() => ({ places: directory, stops: allStops, near: userLocation }))
  const suggestions = finder.suggestions
  const [originCoords, setOriginCoords] = useState<number[] | null>(null)
  const [destinationCoords, setDestinationCoords] = useState<number[]>([])
  const [destinationSelected, setDestinationSelected] = useState(false)
  const [originSelected, setOriginSelected] = useState(false)
  //one list, not a set of lists behind filter tabs. the filters asked the rider to pick an
  //objective before they had seen a single trip, and "least walking" was usually the same trip
  //as the best route anyway - two tabs leading to one answer. the least-walking trip is now
  //either marked on the option it matches, or offered as one more option in the same list
  //the initialiser runs once per mount, which is once per visit to the tab
  const [greeting] = useState(() => GREETINGS[greetingIndex++ % GREETINGS.length])
  //set when Start Trip is pressed, so it stays the same for the whole trip
  const [tripGreeting, setTripGreeting] = useState(TRIP_GREETINGS[0])
  const [tripOptions, setTripOptions] = useState<any[]>([])
  //set when an end of the trip is nowhere near the network. saying so beats planning, finding
  //nothing, and leaving the rider to guess why
  const [outOfArea, setOutOfArea] = useState(false)
  //set when every route found needs a walk longer than a rider should be asked to make
  const [longWalkOnly, setLongWalkOnly] = useState(false)
  //when the first bus for this trip leaves, if that is too long to wait for
  const [nextBusMin, setNextBusMin] = useState<number | null>(null)
  //set when the service day is over, or every trip found would run a bus past the cutoff
  const [pastService, setPastService] = useState(false)
  //how the rider is choosing a time. departAt holds the time for "leave at" and "arrive by" and is
  //null for "leave now", so every existing read of departAt still means "a time was chosen"
  const [timeMode, setTimeMode] = useState<'now' | 'leave' | 'arrive'>('now')
  //set when the rider asked to arrive by a time and no bus (or walk) gets them there in time
  const [noArriveByTrip, setNoArriveByTrip] = useState(false)
  //the routed walking minutes for the trip being planned, so buildOption can show what the
  //rider will really walk rather than the straight line it would otherwise estimate
  const walkTimesRef = useRef<any>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  //whatever the planner currently likes best. only what the rider sees before they commit
  const liveSelectedOption = tripOptions[activeIndex] ?? null
  const [departAt, setDepartAt] = useState<Date | null>(null)
  const [nowTick, setNowTick] = useState(Date.now())
  const [showTimePicker, setShowTimePicker] = useState(false)
  const [tripStarted, setTripStarted] = useState(false)
  //the option the rider committed to when they pressed Start, frozen at that moment
  const [activeTrip, setActiveTrip] = useState<any>(null)

  //once a trip is running this resolves to the frozen snapshot instead of the planner's current
  //answer, so re-planning cannot swap the route out from under someone already riding it. real
  //buses run late, which is exactly when a schedule-driven re-plan fires and exactly when being
  //moved onto a different route is most confusing. keeping the name means every existing read
  //below is correct without being touched
  const selectedOption = tripStarted ? activeTrip : liveSelectedOption
  //each bus in the trip once, for the report link at the bottom. a ride's mode is its route id
  const tripRouteIds = [...new Set<string>((selectedOption?.segments ?? [])
    .map((s: any) => s.mode)
    .filter((mode: string) => mode !== 'walk' && mode !== 'transfer'))]
  const [activeSegmentIndex, setActiveSegmentIndex] = useState(0)
  const [liveUserLocation, setLiveUserLocation] = useState<number[] | null>(null)
  const [liveAccuracy, setLiveAccuracy] = useState<number | null>(null)
  const [liveSpeed, setLiveSpeed] = useState<number | null>(null)
  //where we were standing when the last segment advance fired, and how many
  //consecutive in-range samples we've seen — both guards against false advances
  const advanceAnchorRef = useRef<number[] | null>(null)
  const inRangeCountRef = useRef(0)
  const [tripBounds, setTripBounds] = useState<[number, number, number, number] | null>(null)
  const busPositions = useLiveBuses()
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  //the day the trip is for, and whether any bus runs on it. which days have service comes from the
  //routes' runs (set in the admin) rather than a fixed weekend
  const planDay = departAt ? departAt.getDay() : todayIndex()
  //not until the routes have loaded. with none to check, every day looks like a day off
  const noServiceDay = routes.length > 0 && !servesDay(routes, planDay)

  //how far the rider has to move before their location alone justifies re-planning. below this
  //the trip barely changes, and re-planning costs a full round of Directions calls

  //an alternative is only worth offering when it is a genuinely different way of getting
  //there: different buses, or a different set of changes. the same buses with the boarding
  //stop moved is the same journey, however much later it happens to arrive - that is what
  //produced the "alternative" that rode the same route the long way round for 93 minutes
  //how much later than the best route an alternative may still arrive. past this it is not a
  //choice anybody would make, it is just the planner showing its working
  const MAX_ALTERNATIVE_LATER_MIN = 20

  //the longest walk to the first stop, or from the last one, that any offered route may contain.
  //it is also the cap on the stops RAPTOR is allowed to start from and finish at (see planTrip),
  //so a stop further than this is never considered - rather than being picked as the fastest
  //and then rejected afterwards, which dropped the option instead of falling back to a closer stop
  //raised from 13, which left out places a bus does get near, some schools among them. what keeps a
  //rider from being sent past a close stop to a far one is not this number but the margins below:
  //a stop has to be within a few minutes of the nearest to be considered at all
  const MAX_WALK_SEGMENT_MIN = 20

  //up to these a walk is ordinary: to the first stop or between buses, and from the last stop. past
  //them a stop is held to more, because more can be wrong about it. its time has to be one mapbox
  //measured, since the straight-line guess is well out by then, and it cannot push out a nearer
  //stop for being on the wrong side of a highway (see dropBarriers)
  const USUAL_WALK_MIN = 13
  const USUAL_FINAL_WALK_MIN = 15
  //how many of the nearest stops at each end mapbox always measures. closer than the second number
  //the guess is as good, so those are not paid for
  const MEASURED_STOPS = 5
  const MEASURE_ABOVE_METERS = 300

  //how much closer (in walking minutes) a stop on the SAME route has to be before the further one
  //is dropped. a rider should not be sent to a stop across a highway to save a few minutes of
  //bus when the same route passes a nearer stop shortly after. stops within this margin of the
  //nearest are kept, since two poles on one corner are the same walk
  const NEAR_STOP_MARGIN_MIN = 2

  //the same idea across ALL routes. the margin above only compares stops on one route, so a stop
  //on Red 13 minutes away survived when Gold had one 3 minutes away. a stop further than this
  //beyond the nearest stop of any route is dropped
  const WALK_MARGIN_ANY_ROUTE_MIN = 5

  //a walk whose real time is more than this many times the straight-line estimate is going
  //around something (a highway, a river), not along a street
  const BARRIER_DETOUR_RATIO = 2

  //walking counts for more than riding when choosing between options: standing at a stop or
  //walking is worse than sitting on a bus. only used to rank, the times shown stay real
  const WALK_WEIGHT = 2

  //the least-walking option is planned on its own, from the stops nearest each end only: stops
  //within this many walking minutes of the nearest one are kept
  const LEAST_WALK_MARGIN_MIN = 2
  //and a walking minute counts this much more than riding when picking among those stops
  const LEAST_WALK_WEIGHT = 6

  //the no-road-crossing option may use any stop on the right side of the road, not only the nearest
  //ones, but not one more than this many walking minutes beyond the nearest of them
  const SAFE_WALK_MARGIN_MIN = 6

  //arrive by looks back this far from the chosen time for the latest departure that still arrives on time
  const ARRIVE_BY_SEARCH_WINDOW_MIN = 240

  //once the rider has reached the last stop, being this close to the destination counts as
  //arriving: they can see the place, and walking directions to it are noise. the trip ends itself
  //a few seconds later so the "arrived" message is seen first
  const ARRIVE_NEAR_FINISH_M = 800
  const ARRIVE_FINISH_DELAY_MS = 5000

  //nothing is planned that rides a bus past this, in minutes after midnight (6:30 PM). a hard
  //stop rather than each route's own end time: a trip that departs just before service ends and
  //then rides past it is not one anybody should be told to take
  const SERVICE_END_MIN = 18 * 60 + 30

  //what changing buses costs on top of the wait it already pays. changes were free, so three
  //buses that saved five minutes beat sitting on one - which is not a trade any rider makes.
  //ten minutes is about the cost of getting a connection wrong on a thirty minute headway
  const CHANGE_PENALTY_MIN = 10

  //--- arrival detection tuning (all metres) ---
  //ARRIVE_RADIUS is deliberately not as tight as it could be: consumer GPS is only
  //good to ~5-15m in the open and worse between buildings, so an aggressive radius
  //means the advance simply never fires. Instead it widens to match whatever
  //accuracy the device reports, and the guards below stop early/duplicate advances.
  //the rider must actually travel this far from the last advance before another can
  //fire. this is what stops one GPS fix consuming two segments when their endpoints
  //sit close together — a stop across the road, or a loop that returns near itself.
  //consecutive in-range samples required, so a single GPS spike can't advance us

  // const groupedStops = useMemo(() => stopGrouper(allStops), [allStops])
  // const adjacencyList = useMemo(() => buildTransitGraph(groupedStops, routes), [groupedStops, routes])
  //today's searches run on the times buses are really keeping, with any posted delay added. a trip
  //planned for another day runs on the plain schedule
  //built for the day the trip is on, since runs can differ from day to day
  const timetable = useMemo(() => timetableBuilder(routes, allStops, { withDelays: true, day: planDay }), [routes, allStops, planDay])
  const scheduledTimetable = useMemo(() => timetableBuilder(routes, allStops, { day: planDay }), [routes, allStops, planDay])
  const { halted: serviceHalted } = useServiceStatus()
  const transfers = useMemo(() => buildTransfers(allStops), [allStops])

  //the stops a bus really calls at: every stop of an active route, less any skipped for a detour.
  //RAPTOR only has times for these. a stop outside them - on a special route that is switched off,
  //a suspended route, or skipped - came back with no time at all, and adding a walk to a missing
  //time is what put NaN on trip options. so the planner only ever looks at these
  const servedStops = useMemo(() => {
    const served = new Set(Object.values(timetable).flatMap((route: any) => route.stopIds))
    return allStops.filter((s: any) => served.has(s.id))
  }, [timetable, allStops])


  const routeLookup = useMemo(() => {
    const map: any = {}
    for (const r of routes) map[r.id] = r
    return map
  }, [routes])

  const stopLookup = useMemo(() => {
    const map: any = {}
    for (const s of allStops) map[nodeKey(s.routeId, s.name)] = s
    return map
  }, [allStops])

  const stopById = useMemo(() => {
    const map: any = {}
    for (const s of allStops) map[s.id] = s
    return map
  }, [allStops])

  //where each of a route's stops sits on its shape, worked out once per route and kept until the
  //route or its stops change. a ride is drawn from this rather than by snapping each leg's own
  //stops, which is what keeps a leg on the right pass of a street the route drives twice - Blue
  //drew the whole loop for a short ride when the first stop of the leg landed on the wrong pass
  //(see snapRouteStops in navigation.js)
  const routeSnapCache = useRef<{ [routeId: string]: { shape: any, stops: any, snapped: any } }>({})
  const snappedStopsFor = (route: any, shape: any) => {
    const hit = routeSnapCache.current[route.id]
    if (hit && hit.shape === shape && hit.stops === allStops) return hit.snapped
    const skipped = new Set(route.skippedStops || [])
    const ordered = allStops
      .filter((s: any) => s.routeId === route.id && !skipped.has(s.id))
      .sort((a: any, b: any) => a.stopNum - b.stopNum)
    const snapped = snapRouteStops(shape, ordered)
    routeSnapCache.current[route.id] = { shape, stops: allStops, snapped }
    return snapped
  }

  //the drawn line for a ride and where each of its stops sits along it. planTrip does this to every
  //ride it plans, and a ride rebuilt from a different stop needs exactly the same
  const rideShapeOf = (seg: any) => {
    const route = routeLookup[seg.mode]
    const shape = route?.detourShapePoints?.length ? route.detourShapePoints : route?.shapePoints
    if (!shape?.length) return { coords: seg.stops.map((s: any) => [s.coords[1], s.coords[0]]), stopMeters: undefined }
    const legStops = seg.stops.map((s: any) => ({ id: s.id, lat: s.coords[0], lng: s.coords[1] }))
    const snapped = snappedStopsFor(route, shape)
    return { coords: rideShapeCoords(shape, legStops, snapped), stopMeters: rideStopMeters(shape, legStops, snapped) }
  }

  //the change onto a bus leg, in words. a transfer is part of the bus leg it leads to rather than
  //a step of its own (see foldTransfers in navigation.js), so every place a bus leg is drawn says
  //it the same way: "change here" at a shared pole, a short walk when the stops are apart
  const transferLine = (seg: any) => {
    if (!seg?.transfer) return null
    const name = routeLabel(routeLookup[seg.mode]) || seg.mode
    return seg.transfer.sameStop
      ? `Change to the ${name} here`
      : `Walk ${seg.transfer.minutes} min to the ${name} stop at ${seg.boardStop}`
  }

  //when the timeline has the rider setting off. leaving now moves with the clock, so an old plan
  //does not claim they left ten minutes ago. arrive by goes as late as still works. a chosen
  //departure time is what the plan was already built from
  const plannedLeaveMin = timeMode === 'now'
    ? new Date(nowTick).getHours() * 60 + new Date(nowTick).getMinutes()
    : timeMode === 'arrive' ? selectedOption?.leaveByMin : undefined

  //a trip can only be started while the buses are running. after the last bus, at the weekend, or
  //in the early morning, a plan is shown as a plan only: there is nothing live to follow yet. inside
  //service hours everything is as normal, however long the trip or however far off its bus.
  //service starts START_BEFORE_FIRST_BUS_MIN before the day's first bus, so a rider can set off to
  //catch it, and ends when the last bus on any route is done
  const serviceNow = (() => {
    const now = new Date(nowTick)
    const day = now.getDay()
    const nowMin = now.getHours() * 60 + now.getMinutes()
    const first = firstBusOn(routes, day)
    if (first == null) return false
    const last = routes
      .filter((route: any) => route.isActive !== false && !route.outOfService)
      .reduce((latest: number, route: any) => Math.max(latest, routeDayEnd(route, day)), 0)
    return nowMin >= first - START_BEFORE_FIRST_BUS_MIN && nowMin < last
  })()

  //plan times count from midnight of the plan's day, past 1440 for the day after
  const planClock = (min: number | null | undefined) => {
    if (min == null) return null
    const midnight = new Date(departAt ?? nowTick)
    midnight.setHours(0, 0, 0, 0)
    return new Date(midnight.getTime() + min * 60000)
  }
  const clockWords = (when: Date) =>
    `${when.toDateString() === new Date(nowTick).toDateString() ? '' : `${dayNames[when.getDay()]} `}${minutesToClockString(when.getHours() * 60 + when.getMinutes())}`
  const leaveAt = planClock(selectedOption?.leaveByMin)
  const canStartTrip = serviceNow && !serviceHalted
  //the note names the first bus, the time the plan above shows beside it; a walk-only plan has none
  const firstBusAt = planClock(selectedOption?.segments?.find((s: any) => s.mode !== 'walk' && s.mode !== 'transfer')?.departsAtMin)
  const laterPlanWords = firstBusAt ? `Your first bus leaves ${clockWords(firstBusAt)}` : leaveAt ? `This plan is for ${clockWords(leaveAt)}` : ''

  const activeSegment = tripStarted && selectedOption ? selectedOption.segments[activeSegmentIndex] : null

  //the bus leg the rider is on, as a line they move along (see utils/rideTracker). keyed on the
  //leg's own arrays because the segment object can be rebuilt when walking directions arrive, and
  //starting the ride over at that moment would lose the stops already crossed off
  const rideTrack = useMemo(
    () => (activeSegment && activeSegment.mode !== 'walk' ? buildRideTrack(activeSegment) : null),
    [activeSegment?.mode, activeSegment?.coords, activeSegment?.stops]
  )
  const [rideFix, setRideFix] = useState<any>(null)
  //moves when a rider standing still has to be counted again - see DWELL_RECHECK_MS. the phone sends
  //no new position until the rider moves, so without it the trip waited on a fix that never came
  const [restTick, setRestTick] = useState(0)
  //a state left over from the leg before belongs to a different line
  const ride = rideTrack && rideFix?.track === rideTrack ? rideFix : null

  useEffect(() => {
    if (!rideTrack || !liveUserLocation) return
    const fix = { position: liveUserLocation, accuracy: liveAccuracy, atMs: Date.now() }
    setRideFix((prev: any) => stepRide(rideTrack, prev?.track === rideTrack ? prev : null, fix))
  }, [liveUserLocation, rideTrack, restTick])

  //buses are drawn while riding AND while the plan is for leaving now, so the rider can see where
  //the bus they are about to catch really is. for a later time they would be showing where buses
  //are today, which says nothing about that trip
  const showPlanBuses = tripStarted || timeMode === 'now'

  const tripRouteBuses = useMemo(() => {
    if (!showPlanBuses || !selectedOption || !busPositions.length) return []
    const tripRouteIds = new Set(
      selectedOption.segments.filter((s: any) => s.mode !== 'walk').map((s: any) => s.mode)
    )
    return busPositions.filter((bus: any) => {
      const resolved = resolveBusRoute(bus.attributes.created_user, busDocs, routes)
      return resolved && tripRouteIds.has(resolved.id)
    }).map((bus: any) => {
      const resolved = resolveBusRoute(bus.attributes.created_user, busDocs, routes)
      return { ...bus, routeColor: resolved.color, routeName: resolved.name }
    })
  }, [showPlanBuses, selectedOption, busPositions, busDocs, routes])

  const proximityStatus = useMemo(() => {
    if (!tripStarted || !liveUserLocation || !selectedOption) return null
    const seg = selectedOption.segments[activeSegmentIndex]
    if (!seg) return null
    const segs = selectedOption.segments

    if (activeSegmentIndex === segs.length - 1) {
      let targetLat: number | undefined, targetLng: number | undefined
      if (seg.mode === 'walk') {
        const walkCoords = seg.geometry?.coordinates
        if (walkCoords?.length) {
          const last = walkCoords[walkCoords.length - 1]
          targetLng = last[0]; targetLat = last[1]
        }
      } else {
        const alightStop = stopLookup[nodeKey(seg.mode, seg.alightStop)]
        if (alightStop) { targetLat = alightStop.coords[0]; targetLng = alightStop.coords[1] }
      }
      if (targetLat !== undefined && targetLng !== undefined) {
        //more generous than the advance radius — this only changes the wording on the
        //card, so calling it early is harmless where a wrong advance is not
        const dist = distanceMeters(liveUserLocation[0], liveUserLocation[1], targetLat, targetLng)
        //the last leg being a walk means every bus has been ridden and the rider is at the last stop.
        //close enough to the destination from there, they can see it. needs more than one leg so a
        //short walk-only trip does not "arrive" the moment it starts
        const nearFinish = segs.length > 1 && seg.mode === 'walk' && dist < ARRIVE_NEAR_FINISH_M
        if (dist < ARRIVE_RADIUS_MAX_M * 1.5 || nearFinish) {
          return { type: 'arrived', message: nearFinish ? "You've arrived! Your destination is just ahead." : "You've arrived!" }
        }
      }
    }

    if (seg.mode === 'walk') {
      return { type: 'walk', message: `Walking to ${seg.to === 'DESTINATION' ? 'your destination' : seg.to}` }
    }

    //how far along the bus's own line the rider has got. "next stop" therefore means the stop
    //before it really is behind them, and "get off here" waits until the bus is pulling in
    if (!rideTrack) return null
    const { stopsRemaining, atAlight } = rideProgress(rideTrack, ride)

    if (atAlight) return { type: 'getOff', message: 'Get off here!', stopsRemaining: 0 }
    if (stopsRemaining === 1) return { type: 'getOffSoon', message: `Get off at the next stop — ${seg.alightStop}`, stopsRemaining }
    if (stopsRemaining <= 3) return { type: 'getOffSoon', message: `Get off in ${stopsRemaining} stops`, stopsRemaining }
    return { type: 'riding', message: `${stopsRemaining} stops to ${seg.alightStop}`, stopsRemaining }
  }, [tripStarted, liveUserLocation, activeSegmentIndex, selectedOption, stopLookup, rideTrack, ride])

  //tells the tab bar a trip is running, so the Trip tab shows red while the rider looks elsewhere.
  //cleared if this screen ever goes away, so a trip can never be left showing
  useEffect(() => {
    setTripActive(tripStarted)
    return () => setTripActive(false)
  }, [tripStarted])

  //ends the trip and hands the screen back to the planner. the End Trip button and the automatic
  //finish on arrival both use it
  const endTrip = () => {
    setTripStarted(false)
    //releasing the snapshot hands the screen back to the live planner
    setActiveTrip(null)
    setActiveSegmentIndex(0)
    setLiveUserLocation(null)
  }

  //arriving ends the trip after a short pause. cleared if the rider moves back out of range
  //before it fires, so one jumpy GPS fix cannot end a trip that is not over
  useEffect(() => {
    if (!tripStarted || proximityStatus?.type !== 'arrived') return
    const timer = setTimeout(endTrip, ARRIVE_FINISH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [tripStarted, proximityStatus?.type])

  //--- am I on the bus? ---
  //this is inferred, never required. a rider who taps nothing still gets correct
  //output — the tap is a shortcut and a correction, not the mechanism. anything
  //destructive (replanning, "you missed it") must require positive evidence of NOT
  //riding rather than merely the absence of evidence that they are.
  const VEHICLE_SPEED_MS = 4.5 // ~10mph — well clear of running
  const [ridingOverride, setRidingOverride] = useState<boolean | null>(null)
  const [sawVehicleSpeed, setSawVehicleSpeed] = useState(false)
  const [progressedStops, setProgressedStops] = useState(false)
  const initialStopsRef = useRef<number | null>(null)

  //the moment this leg's bus was actually boarded - from the tap or from the first evidence of
  //moving at road speed. the plan assumed the scheduled bus; a rider who got on a bus that waited
  //for them, or an earlier one, is shown when THEY will get off rather than when the planned bus
  //would have got them there
  const [boardedAt, setBoardedAt] = useState<number | null>(null)

  //set when the rider says they are already on the bus from the walk before it. there is no knowing
  //when they actually got on, so this leg is not re-timed from a boarding moment, which would add the
  //whole ride on top of the part already behind them
  const [joinedMidRide, setJoinedMidRide] = useState(false)
  //the "already on the bus" tap moves to the next leg, and the reset below runs for that leg - so the
  //tap leaves its answer here for the reset to pick up, rather than being wiped by it
  const boardOnNextLegRef = useRef(false)
  //for that rider, the stop the ride is timed from and when the bus was there - see midRideAnchor
  const [rideAnchor, setRideAnchor] = useState<{ stop: number, atMs: number } | null>(null)

  //every leg is a fresh boarding decision
  useEffect(() => {
    const alreadyAboard = boardOnNextLegRef.current
    boardOnNextLegRef.current = false
    setRidingOverride(alreadyAboard ? true : null)
    setJoinedMidRide(alreadyAboard)
    setRideAnchor(null)
    setSawVehicleSpeed(false)
    setProgressedStops(false)
    setBoardedAt(null)
    initialStopsRef.current = null
  }, [activeSegmentIndex])

  //evidence 1 — latched, because a bus sitting at a stop reads as stationary.
  //once you've moved at road speed on this leg, you're aboard.
  useEffect(() => {
    if (liveSpeed !== null && liveSpeed > VEHICLE_SPEED_MS) {
      setSawVehicleSpeed(true)
      //first evidence only - keeps the earliest moment, rather than moving it on every fix
      setBoardedAt((prev) => prev ?? Date.now())
    }
  }, [liveSpeed])

  //evidence 2 — you've been carried past stops. requires 2 to absorb the flicker
  //you get at a boarding stop where two stops sit almost on top of each other.
  useEffect(() => {
    const s = proximityStatus?.stopsRemaining
    if (s == null) return
    if (initialStopsRef.current === null) { initialStopsRef.current = s; return }
    if (s <= initialStopsRef.current - 2) {
      setProgressedStops(true)
      setBoardedAt((prev) => prev ?? Date.now())
    }
  }, [proximityStatus])

  const isRiding = ridingOverride !== null
    ? ridingOverride
    : (activeSegment?.mode !== 'walk' && (sawVehicleSpeed || progressedStops))

  //this leg re-timed from the actual boarding. only this leg: the next connection is still a
  //scheduled bus, which the timetable decides however early this one gets in
  //a rider who got on before telling the app is timed from the stops the ride passes instead, using
  //the timetable minutes between them
  useEffect(() => {
    if (!joinedMidRide || !rideTrack || !ride?.started || !activeSegment?.stopTimes) return
    const { passed } = rideProgress(rideTrack, ride)
    setRideAnchor((prev) => midRideAnchor(prev, {
      passed,
      meters: ride.meters,
      stopMeters: rideTrack.stopMeters,
      stopTimes: activeSegment.stopTimes,
      atMs: Date.now(),
    }))
  }, [joinedMidRide, rideTrack, ride])

  const liveArrival = isRiding && activeSegment?.mode !== 'walk'
    ? (joinedMidRide ? anchoredArrival(rideAnchor, activeSegment?.stopTimes) : liveLegArrival(boardedAt, activeSegment))
    : null

  //the bus the rider is heading for or waiting on, if any - see utils/tripProgress. null once aboard
  const boardingSegment = tripStarted && selectedOption
    ? upcomingBoarding(selectedOption.segments, activeSegmentIndex, isRiding)
    : null
  const boardingLeg = boardingSegment ? selectedOption.segments.indexOf(boardingSegment) : -1

  //the walk to a stop moves on by itself only when the rider reaches the end of the drawn line. that
  //is never guessed from speed: someone on a scooter or a bike moves at bus speed and would be put on
  //the bus while still riding to the stop. so getting past the walk early is the rider's call
  const skipWalk = (alreadyOnBus: boolean) => {
    if (activeSegment?.mode !== 'walk' || boardingLeg !== activeSegmentIndex + 1) return
    //re-anchored here the same way an arrival would, so the next leg's checks start from this spot
    advanceAnchorRef.current = liveUserLocation ? [liveUserLocation[0], liveUserLocation[1]] : null
    inRangeCountRef.current = 0
    boardOnNextLegRef.current = alreadyOnBus
    setActiveSegmentIndex(activeSegmentIndex + 1)
  }

  //the undo for skipWalk, or for a walk that ended on its own too early. back on the walk, the
  //arrival check starts again from here, so standing still at the stop does not jump straight
  //forward again - the rider moves on with "I'm at the stop" or by walking the rest of the way
  const canGoBackToWalk = tripStarted && !!selectedOption && activeSegment?.mode !== 'walk' && !isRiding
    && selectedOption.segments[activeSegmentIndex - 1]?.mode === 'walk'
  const backToWalk = () => {
    if (!canGoBackToWalk) return
    advanceAnchorRef.current = liveUserLocation ? [liveUserLocation[0], liveUserLocation[1]] : null
    inRangeCountRef.current = 0
    setActiveSegmentIndex(activeSegmentIndex - 1)
  }

  //the ride moves on by itself once the rider is at the stop they get off at, but a bus that stops a
  //little short, or a phone that has gone quiet, can leave it waiting. so once "get off here" is up
  //the rider can say they are off, and the trip moves on the same way an arrival would. off the last
  //bus, there is nothing left to follow, so the trip ends
  const canGetOffBus = tripStarted && !!selectedOption && activeSegment?.mode !== 'walk' && isRiding
    && proximityStatus?.type === 'getOff'
  const getOffBus = () => {
    if (!canGetOffBus) return
    if (activeSegmentIndex >= selectedOption.segments.length - 1) { endTrip(); return }
    advanceAnchorRef.current = liveUserLocation ? [liveUserLocation[0], liveUserLocation[1]] : null
    inRangeCountRef.current = 0
    setActiveSegmentIndex(activeSegmentIndex + 1)
  }

  //--- catching the same bus at a different stop ---
  //only while walking to the stop, and only for the bus at the end of that walk - see reboardChoices.
  //it is the same bus, so nothing after it in the trip moves
  const stopsById = useMemo(() => Object.fromEntries(allStops.map((s: any) => [s.id, s])), [allStops])
  const nowMinOf = (ms: number) => {
    const d = new Date(ms)
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
  }
  const otherStops = useMemo(() => {
    if (activeSegment?.mode !== 'walk' || boardingLeg !== activeSegmentIndex + 1 || !liveUserLocation) return []
    return reboardChoices({
      segment: selectedOption.segments[boardingLeg],
      timetable,
      stopsById,
      position: liveUserLocation,
      nowMin: nowMinOf(Date.now()),
      maxMeters: MAX_WALK_METERS,
    })
  }, [activeSegment, boardingLeg, activeSegmentIndex, liveUserLocation, selectedOption, timetable, stopsById, nowTick])
  const [showOtherStops, setShowOtherStops] = useState(false)
  //one of those stops, tapped on the map - the same choices as the list, shown where they are,
  //because a list of names is no help to someone who can see the stop across the road but not its name
  const [pickedStop, setPickedStop] = useState<any>(null)
  const otherStopsGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: otherStops.map((c: any) => ({
      type: 'Feature' as const,
      properties: { id: c.stopId, catchable: c.catchable, color: routeLookup[selectedOption?.segments[boardingLeg]?.mode]?.color ?? '#888' },
      geometry: { type: 'Point' as const, coordinates: [c.coords[1], c.coords[0]] },
    })),
  }), [otherStops, routeLookup, selectedOption, boardingLeg])

  //a rider who walks up to one of those stops instead of the planned one is offered it, never moved
  //onto it: a walk to the planned stop can go straight past another stop for the same bus, and
  //someone just passing it would have their trip changed under them. two fixes in a row at the
  //stop, like every arrival in the app, so one stray fix cannot offer it
  const [standingAt, setStandingAt] = useState<any>(null)
  const standingRef = useRef<{ id: string | null, count: number }>({ id: null, count: 0 })
  useEffect(() => {
    const nowMin = nowMinOf(Date.now())
    const here = otherStops.find((c: any) => c.meters <= arrivalRadius(liveAccuracy) && c.busAtMin >= nowMin)
    const prev = standingRef.current
    const count = here ? (here.stopId === prev.id ? prev.count + 1 : 1) : 0
    standingRef.current = { id: here?.stopId ?? null, count }
    setStandingAt(here && count >= DWELL_SAMPLES ? here : null)
  }, [otherStops])

  //every leg starts with the list closed and nothing offered
  useEffect(() => {
    setShowOtherStops(false)
    setPickedStop(null)
    setStandingAt(null)
    standingRef.current = { id: null, count: 0 }
  }, [activeSegmentIndex])

  //the walk and the ride rebuilt around the chosen stop. a rider already standing there goes
  //straight on to waiting for the bus; anyone else gets a walk to it, with real walking directions
  //fetched the same way the plan's own walks are
  const reboard = (choice: any, alreadyThere: boolean) => {
    if (!selectedOption || !liveUserLocation || boardingLeg !== activeSegmentIndex + 1) return
    const segs = selectedOption.segments
    const walk = segs[activeSegmentIndex]
    const readyAt = nowMinOf(Date.now()) + (alreadyThere ? 0 : choice.walkMin)
    const rebuilt = reboardSegment(segs[boardingLeg], timetable, stopsById, choice, readyAt)
    if (!rebuilt) return

    const ride = { ...rebuilt, ...rideShapeOf(rebuilt), departsAt: minutesToClockString(rebuilt.departsAtMin) }
    const from = [liveUserLocation[1], liveUserLocation[0]]
    const to = [choice.coords[1], choice.coords[0]]
    const newWalk = {
      ...walk,
      to: choice.name,
      minutes: alreadyThere ? 0 : choice.walkMin,
      walkFrom: from,
      walkTo: to,
      geometry: { type: 'LineString', coordinates: [from, to] },
      steps: undefined,
      walkDetail: false,
    }
    const next = { ...selectedOption, segments: segs.map((s: any, i: number) => i === activeSegmentIndex ? newWalk : i === boardingLeg ? ride : s) }

    //the heads-up for the bus is about a different stop now, so it may be said again
    for (const key of [...saidOnTripRef.current]) if (key.startsWith(`${boardingLeg}:bus:`)) saidOnTripRef.current.delete(key)

    setActiveTrip(next)
    //the list and the map card were about the old stop; they open fresh for the new one
    setShowOtherStops(false)
    setPickedStop(null)
    if (alreadyThere) {
      advanceAnchorRef.current = [liveUserLocation[0], liveUserLocation[1]]
      inRangeCountRef.current = 0
      setActiveSegmentIndex(boardingLeg)
      return
    }
    hydrateWalkDirections(next).then((hydrated: any) => {
      if (hydrated !== next) setActiveTrip((cur: any) => (cur === next ? hydrated : cur))
    })
  }

  const confirmReboard = (choice: any) => {
    const route = routeLabel(routeLookup[selectedOption.segments[boardingLeg]?.mode]) || 'the bus'
    Alert.alert(
      `Catch ${route} at ${choice.name}?`,
      `${choice.walkMin} min walk. It is the same bus, there at ${minutesToClockString(choice.busAtMin)}, so the rest of your trip stays the same.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch stop', onPress: () => reboard(choice, false) },
      ],
    )
  }

  //what has already been said on this trip, so a moment is announced once however many gps fixes
  //land inside it
  const saidOnTripRef = useRef(new Set<string>())

  useEffect(() => {
    if (tripStarted) return
    saidOnTripRef.current.clear()
    clearTripAlert()
  }, [tripStarted])

  //the bus the rider is on, told without them having to look. only once they are aboard, so someone
  //still waiting at the stop is not told to get ready to get off
  useEffect(() => {
    if (!tripStarted || !isRiding || !rideTrack || !activeSegment) return
    const { passed, stopsRemaining, atAlight } = rideProgress(rideTrack, ride)
    const alert = rideAlertFor({
      leg: activeSegmentIndex,
      stopsRemaining,
      atAlight,
      alightStop: activeSegment.alightStop,
      nextStop: activeSegment.stops?.[passed]?.name,
    }, saidOnTripRef.current)
    if (!alert) return

    saidOnTripRef.current.add(alert.key)
    announce(alert.spoken)
    if (alert.notify && alert.title && alert.body) notifyRider(alert.title, alert.body)
  }, [tripStarted, isRiding, rideTrack, ride, activeSegmentIndex])

  //each new step of the trip, read out as it begins
  useEffect(() => {
    if (!tripStarted || !activeSegment) return
    clearTripAlert()
    if (activeSegment.mode === 'walk') {
      const to = activeSegment.to === 'DESTINATION' ? 'your destination' : activeSegment.to
      announce(`Walk ${activeSegment.minutes} ${activeSegment.minutes === 1 ? 'minute' : 'minutes'} to ${to}.`)
    } else {
      const name = routeLabel(routeLookup[activeSegment.mode]) || activeSegment.mode
      const change = transferLine(activeSegment)
      announce(`${change ? `${change}. ` : ''}Take the ${name} from ${activeSegment.boardStop} to ${activeSegment.alightStop}.`)
    }
  }, [tripStarted, activeSegmentIndex])

  useEffect(() => {
    if (tripStarted && proximityStatus?.type === 'arrived') announce(proximityStatus.message ?? "You've arrived!")
  }, [tripStarted, proximityStatus?.type])

  //how far into the *current* leg the rider is, counted in sub-steps: turn instructions
  //for a walk, stops for a ride. lets the detail list dim what's already behind them
  //rather than only dimming whole legs.
  const activeSubStepProgress = useMemo(() => {
    if (!tripStarted || !liveUserLocation || !activeSegment) return 0

    if (activeSegment.mode === 'walk') {
      const coords = activeSegment.geometry?.coordinates
      if (!coords?.length || !activeSegment.steps?.length) return 0
      //nearest vertex on the walking line, then distance along the line to reach it
      let bestIdx = 0, bestD = Infinity
      coords.forEach((c: number[], idx: number) => {
        const d = distanceMeters(liveUserLocation[0], liveUserLocation[1], c[1], c[0])
        if (d < bestD) { bestD = d; bestIdx = idx }
      })
      let travelled = 0
      for (let k = 1; k <= bestIdx; k++) {
        travelled += distanceMeters(coords[k - 1][1], coords[k - 1][0], coords[k][1], coords[k][0])
      }
      let acc = 0, doneCount = 0
      for (const s of activeSegment.steps) {
        acc += s.distance || 0
        if (acc <= travelled) doneCount++
        else break
      }
      return doneCount
    }

    //riding: every stop the bus has actually reached
    return rideTrack ? rideProgress(rideTrack, ride).passed : 0
  }, [tripStarted, liveUserLocation, activeSegment, rideTrack, ride])

  //worked out for the bus the rider is about to catch, so it also counts down while they are still
  //walking to the stop
  const busETA = useMemo(() => {
    if (!boardingSegment || !busPositions.length) return null
    const route = routeLookup[boardingSegment.mode]
    if (!route) return null

    const segStops = allStops.filter((s: any) => s.routeId === route.id).sort((a: any, b: any) => a.stopNum - b.stopNum)
    const boardStop = stopLookup[nodeKey(boardingSegment.mode, boardingSegment.boardStop)]
    if (!boardStop || !segStops.length) return null

    const routeBuses = busPositions.filter((bus: any) =>
      resolveBusRoute(bus.attributes.created_user, busDocs, routes)?.id === route.id
    )
    if (!routeBuses.length) return null

    const nearest = findNearestStop(boardStop.coords[0], boardStop.coords[1],
      routeBuses.map((b: any) => ({ coords: [b.geometry.y, b.geometry.x], _raw: b }))
    )
    if (!nearest) return null

    const nearestStopToBus = findNearestStop(nearest._raw.geometry.y, nearest._raw.geometry.x, segStops)
    if (!nearestStopToBus) return null

    //a non-positive gap means this bus is already past your boarding stop, so the
    //wrap is really "the next loop". flagged rather than silently folded in — that
    //fold is what produced "bus 30 min away" while the rider was sitting on it
    let minutesAway = boardStop.minuteOffset - nearestStopToBus.minuteOffset
    let wrapped = false
    if (minutesAway <= 0) { minutesAway += route.frequency[0]; wrapped = true }
    return { minutes: Math.max(1, Math.round(minutesAway)), wrapped }
  }, [boardingSegment, busPositions, routeLookup, stopLookup, allStops, busDocs, routes])

  //the bus coming, told without the rider having to watch the screen. said once per mark per bus,
  //the same way the ride alerts are - see busApproachAlertFor
  useEffect(() => {
    if (!tripStarted || !boardingSegment || !busETA) return
    const alert = busApproachAlertFor({
      leg: boardingLeg,
      minutesAway: busETA.minutes,
      wrapped: busETA.wrapped,
      routeName: routeLabel(routeLookup[boardingSegment.mode]) || boardingSegment.mode,
      boardStop: boardingSegment.boardStop,
    }, saidOnTripRef.current)
    if (!alert) return

    saidOnTripRef.current.add(alert.key)
    announce(alert.spoken)
    notifyRider(alert.title, alert.body)
  }, [tripStarted, boardingLeg, busETA?.minutes, busETA?.wrapped])

  const debouncedOrigin = useDebounce(origin, 400)
  const debouncedDestination = useDebounce(destination, 400)

  useEffect(() => {
    loadRecentDestinations().then(setRecentDestinations)
    //walks measured on earlier launches, so they are not bought again
    loadWalkTimes()
  }, [])

  //home and work are chosen in the search sheet, which saves them itself. read again each time
  //this tab comes into view, so one just chosen is here when the sheet closes
  useFocusEffect(useCallback(() => {
    loadSavedPlaces().then(setSavedPlaces)
  }, []))

  //a trip starting at home or work is timed from the saved spot rather than wherever gps puts the
  //rider this morning, so the walks from it are only ever bought once
  useEffect(() => {
    setWalkAnchors(anchorsOf(savedPlaces))
  }, [savedPlaces])

  const updateSavedPlace = (kind: 'home' | 'work', place: any) => {
    const next = { ...savedPlaces, [kind]: place }
    setSavedPlaces(next)
    saveSavedPlaces(next)
  }

  //which field the suggestions on screen were searched for. a tap used to decide its field from
  //whichever one had focus at that moment, so a list from one box could fill the other
  const suggestionsForRef = useRef<'origin' | 'destination' | null>(null)

  const runSearch = (text: string, field: 'origin' | 'destination') => {
    suggestionsForRef.current = field
    finder.search(text)
  }

  //the "Not listed? Search all addresses" row: mapbox joins the list for this box
  const searchAllAddresses = () => {
    const field = suggestionsForRef.current ?? (activeInput === 'origin' ? 'origin' : 'destination')
    finder.searchAll(field === 'origin' ? origin : destination)
  }

  //choosing home or work happens in the search sheet, in its own mode - a box of its own that says
  //what is being chosen, rather than the To box quietly doing a different job for a while
  const openSetSaved = (kind: 'home' | 'work') => {
    Keyboard.dismiss()
    router.push({ pathname: '/search', params: { setPlace: kind } })
  }

  //a tap on home or work: plans there when it is set, asks for the address when it is not
  const handleSavedPress = (kind: 'home' | 'work') => {
    const place = savedPlaces[kind]
    if (!place) {
      openSetSaved(kind)
      return
    }
    if (activeInput === 'origin') {
      setOriginSelected(true)
      setOrigin(SAVED_LABELS[kind])
      setOriginCoords(place.coords)
      finder.reset()
      return
    }
    setDestinationSelected(true)
    setDestination(SAVED_LABELS[kind])
    finder.reset()
    setDestinationCoords(place.coords)
  }

  //change or forget a saved place. a long press, or the screen reader's actions menu
  const handleSavedOptions = (kind: 'home' | 'work') => {
    const label = SAVED_LABELS[kind]
    Alert.alert(label, savedPlaces[kind]?.address || savedPlaces[kind]?.name || '', [
      //the old address stays until a new one is picked, so cancelling a change loses nothing
      { text: `Change ${label.toLowerCase()}`, onPress: () => openSetSaved(kind) },
      { text: `Remove ${label.toLowerCase()}`, style: 'destructive', onPress: () => updateSavedPlace(kind, null) },
      { text: 'Cancel', style: 'cancel' },
    ])
  }

  //computed from the current list and saved in the same step, rather than inside a state
  //updater - an updater must not have side effects, and saving is one
  const rememberDestination = (place: any) => {
    const next = recordDestination(recentDestinations, place)
    setRecentDestinations(next)
    saveRecentDestinations(next)
  }

  //a recent place already has its coordinates, so choosing one skips both mapbox calls a typed
  //search makes - no suggest, no retrieve
  const handleRecentPress = (place: any) => {
    setDestinationSelected(true)
    setDestination(place.name)
    finder.reset()
    setDestinationCoords(place.coords)
    rememberDestination(place)
  }

  //everything back to how the screen opens: no destination, starting from where the rider is,
  //leaving now. the options go with the destination, since they were a plan for getting there
  const resetPlanner = () => {
    setDestination('')
    setDestinationCoords([])
    setDestinationSelected(false)
    setOrigin('Current location')
    setOriginCoords(null)
    setOriginSelected(false)
    finder.reset()
    setActiveInput(null)
    setTripOptions([])
    setActiveIndex(0)
    setOutOfArea(false)
    setLongWalkOnly(false)
    setNextBusMin(null)
    setPastService(false)
    setNoArriveByTrip(false)
    setTimeMode('now')
    setDepartAt(null)
    setShowTimePicker(false)
    lastPlanRef.current = null
    walkTimesRef.current = null
    //a place sent over from Explore stays on this screen's address until cleared. left there,
    //picking the same place in Explore again would change nothing and the box would stay empty
    router.setParams({ destName: undefined, destLat: undefined, destLng: undefined })
  }

  const handleClearRecents = () => {
    setRecentDestinations([])
    saveRecentDestinations([])
  }

  const handleSuggestionPress = async (suggestion: any) => {
    //the field these suggestions were searched for, not whichever has focus now
    const field = suggestionsForRef.current ?? (activeInput === 'origin' ? 'origin' : 'destination')
    //nothing still in flight may bring the list back over the place just picked
    finder.cancel()
    //the keyboard goes once a place is picked, so the filled box is plainly visible
    Keyboard.dismiss()
    //a place from the directory or a stop came with its coordinates, so there is no retrieve to
    //pay for. mapbox suggestions still need one
    if (suggestion.local) {
      if (field === 'origin') {
        setOriginSelected(true)
        setOrigin(suggestion.name)
        finder.reset()
        setOriginCoords(suggestion.coords)
      } else {
        setDestinationSelected(true)
        setDestination(suggestion.name)
        finder.reset()
        setDestinationCoords(suggestion.coords)
        rememberDestination({ id: suggestion.id, name: suggestion.name, address: suggestion.address || suggestion.full_address, coords: suggestion.coords })
      }
      return
    }

    if (field === 'destination') {
      setDestinationSelected(true)
      setDestination(suggestion.name)
      finder.reset()
      const coords = await retrievePlace(suggestion.mapbox_id)
      setDestinationCoords([coords[1], coords[0]])
      //only a place that resolved - a failed lookup returns no coordinates, and remembering it
      //would offer a destination that cannot be planned to
      if (coords?.length === 2) {
        rememberDestination({
          id: suggestion.mapbox_id,
          name: suggestion.name,
          address: suggestion.full_address,
          coords: [coords[1], coords[0]],
        })
      }
    } else {
      setOriginSelected(true)
      setOrigin(suggestion.name)
      finder.reset()
      const coords = await retrievePlace(suggestion.mapbox_id)
      setOriginCoords([coords[1], coords[0]])
    }
  }

  //Trip Planning from Explore Page
  const { destName, destLat, destLng } = useLocalSearchParams()

  useEffect(() => {
    if (destName && destLat && destLng) {
      //no destinationSelected flag here any more: the geocode effect below only searches while the
      //field is focused, and arriving from Explore never focuses it. the flag used to be reset by
      //that effect's first run on mount, which is how suggestions popped up over a planned trip

      // Populate the UI input so the user sees where they are going
      setDestination(destName as string)
      //a field left focused from an earlier visit would otherwise still be allowed to search
      setActiveInput(null)
      finder.reset()
      
      // Set the coordinates. (Based on your setup, you use [lat, lng])
      setDestinationCoords([Number(destLat), Number(destLng)])
    }
  }, [destName, destLat, destLng])

  const planTrip = async () => {
    // 1. Basic Guards: Don't replan mid-trip or on weekends
    if (tripStarted) return
    //a halt does not stop planning: a rider can still look at how a trip would go on the normal
    //timetable. what it stops is starting one, see canStartTrip
    const effectiveOrigin = originCoords || userLocation
    if (!effectiveOrigin || !destinationCoords.length || !allStops.length || !Object.keys(timetable).length) return
    
    const selectedDate = departAt || new Date()
    setNoArriveByTrip(false)
    if (!servesDay(routes, selectedDate.getDay())) {
      setTripOptions([])
      setOutOfArea(false)
      setLongWalkOnly(false)
      setNextBusMin(null)
      setPastService(false)
      return
    }

    // Service is over for the day: say so now, before spending any Mapbox walking requests
    //not for arrive by: arriving at 7 PM is fine, it is the BUS that has to leave before the cutoff,
    //and the service-window check further down already holds every option to that
    if (timeMode !== 'arrive' && selectedDate.getHours() * 60 + selectedDate.getMinutes() >= SERVICE_END_MIN) {
      setTripOptions([])
      setOutOfArea(false)
      setLongWalkOnly(false)
      setNextBusMin(null)
      setPastService(true)
      return
    }
    setPastService(false)

    // 2. Find nearby stops at the start and end of the trip
    //as far as the longest walk could reach in a straight line, 83 metres a minute. the real walking
    //times below are what decide
    const reach = MAX_WALK_SEGMENT_MIN * 83
    const originNear = findStopsWithin(effectiveOrigin[0], effectiveOrigin[1], servedStops, reach)
    const destNear = findStopsWithin(destinationCoords[0], destinationCoords[1], servedStops, reach)
    if (!originNear.length || !destNear.length) {
      setOutOfArea(true)
      setTripOptions([])
      setLongWalkOnly(false)
      setNextBusMin(null)
      return
    }
    setOutOfArea(false)

    // 3. Mapbox Real Walking Times
    const originStops = originNear.map((r: any) => r.stop)
    const destStops = destNear.map((r: any) => r.stop)
    
    // Check if a direct walk is even feasible (e.g., under 5,000 meters / ~3 miles)
    const directMeters = distanceMeters(effectiveOrigin[0], effectiveOrigin[1], destinationCoords[0], destinationCoords[1]);
    const checkDirectWalk = directMeters <= 5000;

    // Only append the destination to the Mapbox call if it's within walking distance
    const originTargets = [...originStops.map((s: any) => s.coords)];
    if (checkDirectWalk) originTargets.push(destinationCoords);

    //which stops, by their place in the list, are timed by mapbox rather than guessed
    const measuredOf = (near: any[]) => near
      .map((item, i) => ({ i, distance: item.distance }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MEASURED_STOPS)
      .filter(s => s.distance > MEASURE_ABOVE_METERS)
      .map(s => s.i)
    const originMeasured = measuredOf(originNear)
    const destMeasured = measuredOf(destNear)

    const [originWalks, destWalks] = await Promise.all([
      walkMinutesTo(effectiveOrigin, originTargets, { alwaysRoute: checkDirectWalk ? [...originMeasured, originStops.length] : originMeasured }),
      walkMinutesTo(destinationCoords, destStops.map((s: any) => s.coords), { alwaysRoute: destMeasured }),
    ])
    //whatever mapbox just measured is kept for the next launch - see utils/walkTimeStore
    saveWalkTimes()

    // If we didn't ask Mapbox, default directWalkMin to Infinity so the "Walk Only" option is safely ignored
    const directWalkMin = checkDirectWalk 
      ? Math.max(1, Math.round(originWalks[originStops.length] ?? metersToWalkMinutes(directMeters)))
      : Infinity;

    const walkTimes = {
      origin: Object.fromEntries(originStops.map((s: any, i: number) => [nodeKey(s.routeId, s.name), originWalks[i]])),
      destination: Object.fromEntries(destStops.map((s: any, i: number) => [nodeKey(s.routeId, s.name), destWalks[i]])),
      direct: directWalkMin,
    }
    walkTimesRef.current = walkTimes

    // 4. Seed RAPTOR with our Origin Stops
    //a stop whose walk is long for how close it is on the map is on the wrong side of something. those
    //are dropped when any stop with a normal walk exists; if every stop is like that (the destination
    //is across a highway from everything) they are kept, so the rider still gets an answer. they are
    //kept too when the only normal walks are long ones: ten minutes round a highway is a better
    //answer than eighteen along a street
    const dropBarriers = <T extends { ratio: number; walkMins: number }>(stops: T[], usual: number): T[] => {
      const clear = stops.filter(s => s.ratio <= BARRIER_DETOUR_RATIO)
      return clear.some(s => s.walkMins <= usual) ? clear : stops
    }

    const preferCloserStops = <T extends { stop: any; walkMins: number }>(stops: T[]): T[] => {
      const nearestOnRoute: Record<string, number> = {}
      for (const s of stops) {
        nearestOnRoute[s.stop.routeId] = Math.min(nearestOnRoute[s.stop.routeId] ?? Infinity, s.walkMins)
      }
      const nearestOverall = Math.min(...stops.map(s => s.walkMins))
      return stops.filter(s =>
        s.walkMins - nearestOnRoute[s.stop.routeId] <= NEAR_STOP_MARGIN_MIN &&
        s.walkMins - nearestOverall <= WALK_MARGIN_ANY_ROUTE_MIN)
    }

    //is this stop on the far side of its route from the point the rider walks to or from? Mapbox
    //cannot tell, because it will route straight across a highway. see crossesRoute in navigation.js
    const crossesAt = (stop: any, point: number[]) => {
      const route = routeLookup[stop.routeId]
      const shape = route?.detourShapePoints?.length ? route.detourShapePoints : route?.shapePoints
      return !!shape?.length && crossesRoute(shape, null, stop, point)
    }

    //every stop within the walk limit, before the nearest-stop filters. the best-route search
    //narrows these; the no-crossing search needs the stops those filters may have thrown out
    const candidatesFor = (near: any[], walks: number[], measured: number[], point: number[], usual: number) => near
      .map((item, i) => {
        const walkMins = Math.max(1, Math.round(walks[i] ?? metersToWalkMinutes(item.distance)))
        return { stop: item.stop, walkMins, measured: measured.includes(i), ratio: walkMins / Math.max(1, metersToWalkMinutes(item.distance)), crosses: crossesAt(item.stop, point) }
      })
      .filter(s => s.walkMins <= (s.measured ? MAX_WALK_SEGMENT_MIN : usual))
    const originCandidates = candidatesFor(originNear, originWalks, originMeasured, effectiveOrigin, USUAL_WALK_MIN)
    const raptorOriginStops = preferCloserStops(dropBarriers(originCandidates, USUAL_WALK_MIN))

    const destCandidates = candidatesFor(destNear, destWalks, destMeasured, destinationCoords, USUAL_FINAL_WALK_MIN)
    const raptorDestStops = preferCloserStops(dropBarriers(destCandidates, USUAL_FINAL_WALK_MIN))

    const crossingOrigin = new Set(originCandidates.filter(s => s.crosses).map(s => s.stop.id))
    const crossingDest = new Set(destCandidates.filter(s => s.crosses).map(s => s.stop.id))

    if (!raptorOriginStops.length || !raptorDestStops.length) {
      setTripOptions([])
      setLongWalkOnly(true)
      setNextBusMin(null)
      return
    }

    // 5. RUN RAPTOR ENGINE
    //leave now and leave at plan forward from the chosen minute. arrive by plans BACKWARDS: it finds
    //the latest minute the rider can leave and still be there in time, then plans forward from that
   // 5. RUN RAPTOR ENGINE
    const arriveMode = timeMode === 'arrive' && departAt !== null
    
    // Define nowMin right at the top of Step 5 so everything can access it
    let nowMin = selectedDate.getHours() * 60 + selectedDate.getMinutes()
    const targetMin = nowMin
    const searchTimetable = selectedDate.toDateString() === new Date().toDateString() ? timetable : scheduledTimetable

    //the soonest the rider can be at the destination if they leave the origin at startMin
    const earliestArrivalFrom = (startMin: number) => {
      const { roundArrivals: arrivals } = runRaptor(raptorOriginStops, searchTimetable, transfers, startMin, 3)
      let best = Infinity
      for (let k = 1; k <= 3; k++) {
        for (const { stop, walkMins } of raptorDestStops) {
          const at = arrivals[k][stop.id]
          if (at !== Infinity && at + walkMins < best) best = at + walkMins
        }
      }
      return best
    }

    const realNow = new Date()
    const isToday = selectedDate.toDateString() === realNow.toDateString()
    const realNowMin = realNow.getHours() * 60 + realNow.getMinutes()

    let busFeasible = true
    if (arriveMode) {
      //leaving later never gets there sooner, so the latest workable departure is found by halving
      //the range. never earlier than right now when the target is today
      const earliestStart = Math.max(isToday ? realNowMin : 0, targetMin - ARRIVE_BY_SEARCH_WINDOW_MIN)
      if (earliestStart >= targetMin || earliestArrivalFrom(earliestStart) > targetMin) {
        busFeasible = false
      } else {
        let lo = earliestStart, hi = targetMin
        while (hi - lo > 1) {
          const mid = Math.floor((lo + hi) / 2)
          if (earliestArrivalFrom(mid) <= targetMin) lo = mid
          else hi = mid
        }
        nowMin = earliestArrivalFrom(hi) <= targetMin ? hi : lo
      }
    }

    // 6. Extract the Pareto Set (Fastest + Acceptable Alternatives)
    const rawOptions: any[] = []
    let absoluteBestTime = Infinity

    //one option from a journey RAPTOR found: its legs, how it ends, and when the rider has to leave
    const buildBusOption = (idPrefix: string, k: number, stop: any, walkMins: number, arrivalAtBusStop: number, parents: any[], originList: any[]) => {
      const finalArrival = arrivalAtBusStop + walkMins
      const segments: any[] = reconstructJourney(k, parents, stop.id, searchTimetable, stopById, nowMin)

      // Delete useless "walking transfers" at the end of the trip
      if (segments.length > 0 && segments[segments.length - 1].mode === 'transfer') {
        segments.pop()
      }

      segments.push({
        mode: 'walk',
        from: stopById[stop.id].name,
        to: 'DESTINATION',
        minutes: walkMins,
        walkFrom: [stopById[stop.id].coords[1], stopById[stop.id].coords[0]],
        walkTo: [destinationCoords[1], destinationCoords[0]],
        geometry: { type: "LineString", coordinates: [[stopById[stop.id].coords[1], stopById[stop.id].coords[0]], [destinationCoords[1], destinationCoords[0]]] },
        walkDetail: false
      })

      const firstBusLeg = segments.find(s => s.mode !== 'walk' && s.mode !== 'transfer')
      let boardStopId: string | null = null
      if (firstBusLeg) {
        const boardStopObj = stopLookup[nodeKey(firstBusLeg.mode, firstBusLeg.boardStop)]
        boardStopId = boardStopObj.id
        const initialWalk = originList.find(s => s.stop.id === boardStopObj.id)
        segments.unshift({
          mode: 'walk',
          from: 'ORIGIN',
          to: boardStopObj.name,
          minutes: initialWalk?.walkMins || 5,
          walkFrom: [effectiveOrigin[1], effectiveOrigin[0]],
          walkTo: [boardStopObj.coords[1], boardStopObj.coords[0]],
          geometry: { type: "LineString", coordinates: [[effectiveOrigin[1], effectiveOrigin[0]], [boardStopObj.coords[1], boardStopObj.coords[0]]] },
          walkDetail: false
        })
      }

      // Fingerprint ONLY the bus sequence (e.g., "Gold|Red")
      const busSequence = segments
        .filter(s => s.mode !== 'walk' && s.mode !== 'transfer')
        .map(s => s.mode)
        .join('|')

      //when the rider has to set off from the origin to make the first bus
      const firstBus = segments.find(s => s.mode !== 'walk' && s.mode !== 'transfer')
      const originWalk = segments[0]?.mode === 'walk' && segments[0].from === 'ORIGIN' ? segments[0].minutes : 0
      const leaveByMin = firstBus ? firstBus.departsAtMin - originWalk : nowMin

      //the same buses, boarding and getting off at the same stops: the same journey
      const lastBus = [...segments].reverse().find(s => s.mode !== 'walk' && s.mode !== 'transfer')
      const journeyKey = `${busSequence}|${firstBus?.boardStop}|${lastBus?.alightStop}`

      return {
        //the rider crosses a road to reach the first stop or to reach the destination from the last
        crossesRoad: (boardStopId !== null && crossingOrigin.has(boardStopId)) || crossingDest.has(stop.id),
        journeyKey,
        id: `${idPrefix}_${k}_${stop.id}`,
        label: k === 1 ? "Direct route" : `${k-1} transfer(s)`,
        //arrive by counts the trip from when the rider must leave, not from the planning minute
        totalMin: Math.round(finalArrival - (arriveMode ? leaveByMin : nowMin)),
        arriveBy: minutesToClockString(finalArrival),
        arriveMin: finalArrival,
        leaveByMin,
        segments,
        fingerprint: busSequence
      }
    }

    //the least-walking and no-crossing trips often ride the same buses as the best route, just
    //getting on or off somewhere else, so they cannot go through the same-buses check below or
    //they would vanish. they are the same trip only when the stops match too, and then the
    //existing option simply gets the flag
    const addSpecial = (opt: any, flag: 'leastWalking' | 'noCrossing') => {
      const same = rawOptions.find(o => o.journeyKey === opt.journeyKey)
      if (same) {
        same[flag] = true
        return
      }
      rawOptions.push({ ...opt, fingerprint: `${opt.fingerprint}#${flag}`, [flag]: true })
    }

    //the same buses twice is the same journey: keep whichever gets there first
    const addOption = (opt: any) => {
      const existingIdx = rawOptions.findIndex(o => o.fingerprint === opt.fingerprint)
      if (existingIdx === -1) rawOptions.push(opt)
      else if (opt.arriveMin < rawOptions[existingIdx].arriveMin) rawOptions[existingIdx] = opt
    }

    if (busFeasible) {
      const { roundArrivals, parents } = runRaptor(raptorOriginStops, searchTimetable, transfers, nowMin, 3)
      //the same search with walking counted double. this picks WHICH options are offered; the real
      //arrival time (absoluteBestTime) is what is shown and what the walk-only check below compares to
      let bestScore = Infinity

      // PASS 1: Find the absolute fastest arrival time possible
      for (let k = 1; k <= 3; k++) {
        for (const { stop, walkMins } of raptorDestStops) {
          const arrival = roundArrivals[k][stop.id]
          if (arrival === Infinity) continue
          if (arrival + walkMins < absoluteBestTime) absoluteBestTime = arrival + walkMins
          if (arrival + walkMins * WALK_WEIGHT < bestScore) bestScore = arrival + walkMins * WALK_WEIGHT
        }
      }

      // PASS 2: Reconstruct ANY journey that arrives within your 20-minute allowance
      if (absoluteBestTime !== Infinity) {
        const maxAllowedScore = bestScore + MAX_ALTERNATIVE_LATER_MIN

        for (let k = 1; k <= 3; k++) {
          for (const { stop, walkMins } of raptorDestStops) {
            const arrivalAtBusStop = roundArrivals[k][stop.id]
            if (arrivalAtBusStop === Infinity) continue
            if (arrivalAtBusStop + walkMins * WALK_WEIGHT > maxAllowedScore) continue
            addOption(buildBusOption('raptor_alt', k, stop, walkMins, arrivalAtBusStop, parents, raptorOriginStops))
          }
        }
      }

      // PASS 3: the least-walking trip, planned on its own. The best-route search above may never
      // look at it, because a trip that walks less is usually a trip that arrives later. Here only
      // the stops nearest each end are allowed, and walking counts six times over, so what comes back
      // is the trip with the shortest walks that still gets there sensibly
      const nearestOnly = (list: any[]) => {
        const nearest = Math.min(...list.map(s => s.walkMins))
        return list.filter(s => s.walkMins - nearest <= LEAST_WALK_MARGIN_MIN)
      }
      const leastOrigin = nearestOnly(raptorOriginStops)
      const leastDest = nearestOnly(raptorDestStops)
      //nothing to do when the best-route search already used only the nearest stops
      if (leastOrigin.length < raptorOriginStops.length || leastDest.length < raptorDestStops.length) {
        const least = runRaptor(leastOrigin, searchTimetable, transfers, nowMin, 3)
        let pick: { k: number; stop: any; walkMins: number; at: number; score: number } | null = null
        for (let k = 1; k <= 3; k++) {
          for (const { stop, walkMins } of leastDest) {
            const at = least.roundArrivals[k][stop.id]
            if (at === Infinity) continue
            const score = at + walkMins * LEAST_WALK_WEIGHT
            if (!pick || score < pick.score) pick = { k, stop, walkMins, at, score }
          }
        }
        if (pick) {
          addSpecial(buildBusOption('raptor_least', pick.k, pick.stop, pick.walkMins, pick.at, least.parents, leastOrigin), 'leastWalking')
        }
      }
    }

    // PASS 4: the trip that never has the rider cross a road, offered next to the fast one. The best
    // route may get off on the far side of the highway because that is quickest. This search only
    // allows stops on the same side of the road as the walk's other end, so the bus rides on - round
    // the turnaround and back the other way if need be - to a stop the rider can walk from safely
    if (busFeasible && (crossingOrigin.size > 0 || crossingDest.size > 0)) {
      const sideOf = (list: any[], usual: number) => {
        const safe = dropBarriers(list.filter(s => !s.crosses), usual)
        if (!safe.length) return safe
        const nearest = Math.min(...safe.map(s => s.walkMins))
        return safe.filter(s => s.walkMins - nearest <= SAFE_WALK_MARGIN_MIN)
      }
      const safeOrigin = sideOf(originCandidates, USUAL_WALK_MIN)
      const safeDest = sideOf(destCandidates, USUAL_FINAL_WALK_MIN)
      if (safeOrigin.length && safeDest.length) {
        const safe = runRaptor(safeOrigin, searchTimetable, transfers, nowMin, 3)
        let pick: { k: number; stop: any; walkMins: number; at: number; score: number } | null = null
        for (let k = 1; k <= 3; k++) {
          for (const { stop, walkMins } of safeDest) {
            const at = safe.roundArrivals[k][stop.id]
            if (at === Infinity) continue
            const score = at + walkMins * WALK_WEIGHT
            if (!pick || score < pick.score) pick = { k, stop, walkMins, at, score }
          }
        }
        if (pick) {
          addSpecial(buildBusOption('raptor_safe', pick.k, pick.stop, pick.walkMins, pick.at, safe.parents, safeOrigin), 'noCrossing')
        }
      }
    }

    // --- 6.5 DIRECT WALK INJECTION & LEAST WALKING FLAG ---

    // Always offer a Walk Only option if it beats the best bus time, or if it's a brisk walk (under 15 mins)
    if (directWalkMin < (absoluteBestTime - nowMin) || directWalkMin <= 15) {
      //arrive by: leave just early enough to walk there by the target, unless that is already past
      const walkLeaveBy = arriveMode ? targetMin - directWalkMin : nowMin
      const walkInTime = !arriveMode || !isToday || walkLeaveBy >= realNowMin
      if (walkInTime) {
        rawOptions.push({
          id: 'walk_only',
          label: 'Walk only',
          totalMin: directWalkMin,
          arriveBy: minutesToClockString(walkLeaveBy + directWalkMin),
          arriveMin: walkLeaveBy + directWalkMin,
          leaveByMin: walkLeaveBy,
          segments: [{
            mode: 'walk',
            from: 'ORIGIN',
            to: 'DESTINATION',
            minutes: directWalkMin,
            walkFrom: [effectiveOrigin[1], effectiveOrigin[0]],
            walkTo: [destinationCoords[1], destinationCoords[0]],
            geometry: { type: "LineString", coordinates: [[effectiveOrigin[1], effectiveOrigin[0]], [destinationCoords[1], destinationCoords[0]]] },
            walkDetail: false
          }],
          fingerprint: 'walk_only'
        })
      }
    }

    //arrive by: only what actually gets there in time
    if (arriveMode) {
      const onTime = rawOptions.filter(opt => opt.arriveMin <= targetMin)
      rawOptions.splice(0, rawOptions.length, ...onTime)
    }

    // Flag the bus trip that walks the least, so the list can say so. Walk only is not flagged: it has
    // its own label, and "least walking" should point at a trip that rides a bus
    let minWalk = Infinity
    let leastWalkOpt: any = null
    for (const opt of rawOptions) {
      if (opt.fingerprint === 'walk_only') continue
      const totalWalk = opt.segments.reduce((acc: number, s: any) => acc + (s.mode === 'walk' ? s.minutes : 0), 0)
      if (totalWalk < minWalk || (totalWalk === minWalk && opt.totalMin < leastWalkOpt.totalMin)) {
        minWalk = totalWalk
        leastWalkOpt = opt
      }
    }
    if (leastWalkOpt && !rawOptions.some(o => o.leastWalking)) leastWalkOpt.leastWalking = true

    //fastest first, but every change of bus has to earn its place. the minutes shown stay real,
    //this only decides the order, so one bus beats three unless the three really save time
    const busesOn = (opt: any) => opt.segments.filter((s: any) => s.mode !== 'walk' && s.mode !== 'transfer').length
    const rankOf = (opt: any) => opt.totalMin + Math.max(0, busesOn(opt) - 1) * CHANGE_PENALTY_MIN
    rawOptions.sort((a, b) => rankOf(a) - rankOf(b))

    // 7. Format the lines to draw on the Mapbox UI
    for (const opt of rawOptions) {
      for (const seg of opt.segments) {
        if (seg.mode !== 'walk' && seg.mode !== 'transfer') {
          Object.assign(seg, rideShapeOf(seg))
          seg.departsAt = minutesToClockString(seg.departsAtMin)
        }
      }
    }

    // 8. Service Window & Max Wait Policy
    const MAX_WAIT_MIN = 90
    const inService = rawOptions.filter(opt =>
      opt.segments.every((s: any) =>
        s.mode === 'walk' || s.mode === 'transfer' || (s.departsAtMin + s.minutes) <= SERVICE_END_MIN
      )
    )
    setPastService(rawOptions.length > 0 && inService.length === 0)

    const validOptions = inService.filter(opt => {
      const firstBus = opt.segments.find((s: any) => s.mode !== 'walk' && s.mode !== 'transfer')
      if (!firstBus) return true 
      return (firstBus.departsAtMin - nowMin) <= MAX_WAIT_MIN
    })

    // 9. Long Walk Filtering
    const hasShortWalks = (opt: any) =>
      !opt.segments.some((seg: any) => {
        if (seg.mode !== 'walk') return false;
        //a walk between two buses is still held to the ordinary limit
        if (seg.to !== 'DESTINATION' && seg.from !== 'ORIGIN') return seg.minutes > USUAL_WALK_MIN;
        return seg.minutes > MAX_WALK_SEGMENT_MIN;
      })
    const walkable = validOptions.filter(hasShortWalks)

    //early in the morning a good trip can be dropped only because its bus is hours away. the rider is
    //told when it leaves: blaming a long walk sent them looking for a closer stop they did not need
    const busTimes = inService.filter(hasShortWalks)
      .map(opt => opt.segments.find((s: any) => s.mode !== 'walk' && s.mode !== 'transfer')?.departsAtMin)
      .filter(min => min != null)
    const waitingForBus = !arriveMode && walkable.length === 0 && busTimes.length > 0
    setNextBusMin(waitingForBus ? Math.min(...busTimes) : null)

    setLongWalkOnly(validOptions.length > 0 && walkable.length === 0 && !waitingForBus)
    //arrive by with nothing that makes it in time
    setNoArriveByTrip(arriveMode && validOptions.length === 0)
    setTripOptions(walkable)
    setActiveIndex(0)
  }
  useEffect(() => {
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') {
        setUserLocation([31.3271, -89.2903])
        return
      }
      const loc = await Location.getCurrentPositionAsync({})
      setUserLocation([loc.coords.latitude, loc.coords.longitude])
    })()
  }, [])

  //while the rider is relying on "current location" as their origin, keep it live —
  //someone walking should always be planned from where they actually are, not from
  //wherever they opened the app. distanceInterval throttles this: replanning runs
  //dijkstra three times plus walking-directions fetches, so we only want it on a
  //real move, not on every GPS sample. stops once an explicit origin is typed or
  //the trip starts (the nav watcher below takes over then).
  useEffect(() => {
    if (originCoords || tripStarted) return
    let sub: Location.LocationSubscription | null = null
    ;(async () => {
      const { status } = await Location.getForegroundPermissionsAsync()
      if (status !== 'granted') return
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 30 },
        (loc) => setUserLocation([loc.coords.latitude, loc.coords.longitude])
      )
    })()
    return () => { sub?.remove() }
  }, [originCoords, tripStarted])

  useEffect(() => {
    if (!debouncedOrigin) finder.reset()
    if (!debouncedOrigin || originSelected || debouncedOrigin === 'Current location') { setOriginSelected(false); if (!debouncedOrigin || debouncedOrigin === 'Current location') setOriginCoords(null); return }
    //only search for what is being typed. an origin set any other way never had the field focused
    if (activeInput !== 'origin') return
    runSearch(debouncedOrigin, 'origin')
  }, [debouncedOrigin])

  useEffect(() => {
    //a box cleared by hand also clears what it was suggesting, so the list does not hang over home and work
    if (!debouncedDestination) finder.reset()
    if (!debouncedDestination || destinationSelected) { setDestinationSelected(false); return }
    //only search for what is being typed. a destination that came from Explore or a recent was
    //never typed, so there is nothing to suggest - and it saves a Mapbox call
    if (activeInput !== 'destination') return
    runSearch(debouncedDestination, 'destination')
  }, [debouncedDestination])

  //planTrip used to re-run on every userLocation change, and the location watcher fires every
  //30m of movement — so a rider walking with a destination typed in re-planned constantly,
  //burning a full set of Directions calls each time and reshuffling the options under them.
  //Typing an origin or destination still re-plans immediately; only GPS drift is filtered.
  const lastPlanRef = useRef<{ origin: number[]; destination: number[] } | null>(null)

  //a departure time or a posted delay invalidates the plan regardless of where the rider
  //is. declared above the effect that plans, since effects run in order and it has to see this
  useEffect(() => {
    lastPlanRef.current = null
  }, [departAt, timeMode, timetable])

  useEffect(() => {
    if (tripStarted) return

    const effectiveOrigin = originCoords || userLocation
    if (!effectiveOrigin || !destinationCoords.length) return

    const previous = lastPlanRef.current
    const destinationMoved =
      !previous ||
      previous.destination[0] !== destinationCoords[0] ||
      previous.destination[1] !== destinationCoords[1]

    const originMoved =
      !previous ||
      distanceMeters(previous.origin[0], previous.origin[1], effectiveOrigin[0], effectiveOrigin[1]) >= REPLAN_DISTANCE_M

    if (!destinationMoved && !originMoved) return

    lastPlanRef.current = { origin: effectiveOrigin, destination: destinationCoords }
    planTrip()
  }, [originCoords, destinationCoords, userLocation, timetable, departAt, timeMode, tripStarted])

  //Turn-by-turn is fetched only for the option the rider is actually looking at. Every option is
  //planned with an estimated walk, which is what the list needs; the real Mapbox route is worth
  //paying for once they commit to one. Re-running for a trip already started is pointless — the
  //snapshot is frozen and already hydrated.
  useEffect(() => {
    if (tripStarted || !selectedOption) return
    if (!selectedOption.segments?.some((seg: any) => seg.mode === 'walk' && seg.walkDetail === false)) return

    let cancelled = false
    const index = activeIndex

    hydrateWalkDirections(selectedOption).then((hydrated: any) => {
      if (cancelled || hydrated === selectedOption) return
      setTripOptions((prev: any[]) => {
        if (!prev[index] || prev[index].id !== hydrated.id) return prev
        const next = [...prev]
        //the flag is the list's, not the option's - hydrating a walk must not drop it
        next[index] = { ...hydrated, leastWalking: prev[index].leastWalking }
        return next
      })
    })

    return () => { cancelled = true }
  }, [selectedOption, tripStarted, activeIndex])

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  //re-plan once the bus we quoted has left, but only while the rider is still choosing. without
  //the guard this fired the instant they boarded - nowM passes departsAtMin as the bus pulls
  //away - and rebuilt the trip around someone already on it
  useEffect(() => {
    if (tripStarted || departAt !== null || !selectedOption) return
    const firstBus = selectedOption.segments.find((s: any) => s.mode !== "walk")
    if (!firstBus) return
    const nowM = new Date().getHours() * 60 + new Date().getMinutes()
    if (nowM > firstBus.departsAtMin) planTrip()
  }, [nowTick])

  //setCamera rather than flyTo — flyTo only moves the centre and keeps whatever zoom
  //the camera already had, which left the map sitting at globe zoom on first load.
  //fires once: userLocation now updates continuously while the rider is using their
  //current position as the origin, and re-centring on every one of those would drag
  //the map out from under them mid-pan
  const didCentreOnUser = useRef(false)
  useEffect(() => {
    if (!userLocation || !cameraRef.current || didCentreOnUser.current) return
    didCentreOnUser.current = true
    cameraRef.current.setCamera({
      centerCoordinate: [userLocation[1], userLocation[0]],
      zoomLevel: 14,
      animationDuration: 500,
    })
  }, [userLocation])

  //frames the planned trip if there is one, otherwise falls back to the rider's
  //location and finally to Hattiesburg — also drives the reset control
  const resetCamera = useCallback(() => {
    if (!cameraRef.current) return
    const allCoords = selectedOption
      ? selectedOption.segments.flatMap((seg: any) =>
          seg.mode === "walk" ? seg.geometry?.coordinates ?? [] : seg.coords ?? []
        )
      : []

    if (allCoords.length) {
      const lngs = allCoords.map((c: number[]) => c[0])
      const lats = allCoords.map((c: number[]) => c[1])
      cameraRef.current.fitBounds(
        [Math.max(...lngs), Math.max(...lats)],
        [Math.min(...lngs), Math.min(...lats)],
        60
      )
      return
    }

    cameraRef.current.setCamera({
      centerCoordinate: userLocation ? [userLocation[1], userLocation[0]] : [-89.2903, 31.3271],
      zoomLevel: userLocation ? 14 : 12,
      animationDuration: 500,
    })
  }, [selectedOption, userLocation])

  useEffect(() => {
    if (tripStarted) return
    resetCamera()
  }, [selectedOption])

  useEffect(() => {
    if (!tripStarted) {
      setTripBounds(null)
      return
    }
    if (!selectedOption || !cameraRef.current) return
    const allCoords = selectedOption.segments.flatMap((seg: any) =>
      seg.mode === "walk" ? seg.geometry?.coordinates ?? [] : seg.coords ?? []
    )
    if (liveUserLocation) {
      allCoords.push([liveUserLocation[1], liveUserLocation[0]])
    } else if (userLocation) {
      allCoords.push([userLocation[1], userLocation[0]])
    }
    if (!allCoords.length) return
    const lngs = allCoords.map((c: number[]) => c[0])
    const lats = allCoords.map((c: number[]) => c[1])
    cameraRef.current.fitBounds(
      [Math.max(...lngs), Math.max(...lats)],
      [Math.min(...lngs), Math.min(...lats)],
      80
    )
    const PAD = 0.008
    setTripBounds([
      Math.min(...lngs) - PAD,
      Math.min(...lats) - PAD,
      Math.max(...lngs) + PAD,
      Math.max(...lats) + PAD,
    ])
  }, [tripStarted])

  useEffect(() => {
    if (!tripStarted) {
      //clear the guards so the next trip starts from a clean slate
      advanceAnchorRef.current = null
      inRangeCountRef.current = 0
      setLiveAccuracy(null)
      setLiveSpeed(null)
      return
    }
    //position comes from the background task rather than a watcher this screen owns, so fixes keep
    //arriving with the phone locked or pocketed - which is most of a bus ride. watchPositionAsync
    //only delivers while the app is in front, so the advance guards below would stall and then
    //lurch when the rider next looked at their phone. accuracy and speed still ride along, since
    //the adaptive radius and the boarding inference both depend on them
    const unsubscribe = subscribeToTripLocation((fix) => {
      setLiveUserLocation(fix.coords)
      setLiveAccuracy(fix.accuracy)
      setLiveSpeed(fix.speed)
    })
    startTripLocationUpdates()
    return () => {
      unsubscribe()
      stopTripLocationUpdates()
    }
  }, [tripStarted])

  //Deciding whether the rider has finished this leg lives in utils/tripProgress, where it is
  //plain numbers in and plain numbers out. It used to sit inline here, tangled with two refs
  //and three pieces of state, and it is the only logic in this file that produced real
  //navigation bugs - a trip that froze on start, and a leg skipped twice off one GPS fix.
  //Both are now tests rather than bus rides. What is left here is the React part: read the
  //refs, hand them over, write back whatever comes out.
  useEffect(() => {
    if (!tripStarted || !liveUserLocation || !selectedOption) return

    const segs = selectedOption.segments
    if (activeSegmentIndex >= segs.length - 1) return

    //a bus leg ends when the ride reaches the end of its line. distance to the stop alone could
    //end it early on a street the route drives twice, passing the stop on the opposite side
    if (rideTrack) {
      const arrivalFixes = ride?.arrivalFixes ?? 0
      if (arrivalFixes < DWELL_SAMPLES) {
        //off the bus and standing at the stop, the phone sends nothing new, so the same spot is
        //counted again shortly - see DWELL_RECHECK_MS
        if (arrivalFixes === 0) return
        const recheck = setTimeout(() => setRestTick((n) => n + 1), DWELL_RECHECK_MS)
        return () => clearTimeout(recheck)
      }
      advanceAnchorRef.current = [liveUserLocation[0], liveUserLocation[1]]
      inRangeCountRef.current = 0
      setActiveSegmentIndex(activeSegmentIndex + 1)
      return
    }

    const target = segmentTarget(segs[activeSegmentIndex], stopLookup)
    if (!target) return

    const result = evaluateAdvance({
      position: liveUserLocation,
      target,
      anchor: advanceAnchorRef.current,
      accuracy: liveAccuracy,
      inRangeCount: inRangeCountRef.current,
    })

    //assigned unconditionally: the decision owns both pieces of carried state, so this side
    //never has to work out which guard reset what
    inRangeCountRef.current = result.inRangeCount
    advanceAnchorRef.current = result.anchor

    if (result.advance) { setActiveSegmentIndex(activeSegmentIndex + 1); return }

    //in range once, then standing still at the stop: no second fix will come, so this one is
    //counted again shortly - see DWELL_RECHECK_MS. a new fix before then cancels it
    if (result.inRangeCount > 0) {
      const recheck = setTimeout(() => setRestTick((n) => n + 1), DWELL_RECHECK_MS)
      return () => clearTimeout(recheck)
    }
  }, [liveUserLocation, liveAccuracy, tripStarted, activeSegmentIndex, selectedOption, stopLookup, rideTrack, ride, restTick])

  const tripBusGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: tripRouteBuses.map((bus: any) => ({
      type: 'Feature' as const,
      properties: { color: bus.routeColor },
      geometry: { type: 'Point' as const, coordinates: [bus.geometry.x, bus.geometry.y] },
    })),
  }), [tripRouteBuses])

  //the trip's lines, as two collections rather than one source per segment. mapbox adds a
  //layer when its source mounts, so a source keyed on the option id re-mounted every time the
  //rider picked a different option - and the new line layer went in ABOVE the stop layers,
  //which had not moved. That is why stops kept disappearing under the route line. These two
  //sources never unmount, so the stops declared after them stay on top for good.
  //
  //Walking and riding are separate because a dashed line cannot be switched on per feature;
  //everything else that differs - colour, width, dimming - travels on the feature itself
  const tripLineGeoJSON = useMemo(() => {
    const empty = { type: 'FeatureCollection' as const, features: [] as any[] }
    if (!selectedOption) return { walk: empty, ride: empty }

    const walk: any[] = []
    const ride: any[] = []

    selectedOption.segments.forEach((seg: any, i: number) => {
      const coordinates = seg.mode === "walk" ? (seg.geometry?.coordinates ?? []) : (seg.coords ?? [])
      if (coordinates.length < 2) return
      const isActive = tripStarted && i === activeSegmentIndex
      const feature = {
        type: 'Feature' as const,
        properties: {
          color: seg.mode === "walk" ? '#64748b' : (routeLookup[seg.mode]?.color ?? '#888'),
          width: seg.mode === "walk"
            ? (isActive ? 5 : (tripStarted ? 2 : 3))
            : (isActive ? 7 : (tripStarted ? 3 : 5)),
          opacity: isActive || !tripStarted ? 1 : 0.3,
        },
        geometry: { type: 'LineString' as const, coordinates },
      }
      ;(seg.mode === "walk" ? walk : ride).push(feature)
    })

    return {
      walk: { type: 'FeatureCollection' as const, features: walk },
      ride: { type: 'FeatureCollection' as const, features: ride },
    }
  }, [selectedOption, tripStarted, activeSegmentIndex, routeLookup])

  //every stop the bus calls at between boarding and alighting. seg.stops already holds them,
  //because the graph is built stop to stop, so dijkstra's path walks through all of them - they
  //just were not being drawn. seeing the line of them shrink is how a rider judges when to get
  //off without counting in their head. board and alight are excluded here since the layer below
  //draws those larger and labelled on top of these.
  const intermediateStopGeoJSON = useMemo(() => {
    if (!selectedOption) return null
    const features: any[] = []

    selectedOption.segments.forEach((seg: any, i: number) => {
      if (seg.mode === 'walk' || !seg.stops?.length) return
      const color = routeLookup[seg.mode]?.color ?? '#888'
      const legDone = tripStarted && i < activeSegmentIndex
      const legActive = tripStarted && i === activeSegmentIndex

      seg.stops.forEach((s: any, j: number) => {
        if (j === 0 || j === seg.stops.length - 1) return
        const stop = stopLookup[nodeKey(seg.mode, s.name)]
        if (!stop) return

        //same rule the detail list dims by, so the map and the list can never disagree
        const passed = legDone || (legActive && j < activeSubStepProgress)

        features.push({
          type: 'Feature' as const,
          properties: { color, name: s.name, passed },
          geometry: { type: 'Point' as const, coordinates: [stop.coords[1], stop.coords[0]] },
        })
      })
    })

    return features.length ? { type: 'FeatureCollection' as const, features } : null
  }, [selectedOption, stopLookup, routeLookup, tripStarted, activeSegmentIndex, activeSubStepProgress])

  //both ends of every bus leg — the stop you walk to and board at, and the stop you
  //get off at. these are the only two stops on the whole map the rider has to act on,
  //so they're drawn distinctly from the ordinary route dots and labelled.
  const rideStopGeoJSON = useMemo(() => {
    if (!selectedOption) return null
    const features: any[] = []
    selectedOption.segments.forEach((seg: any, i: number) => {
      if (seg.mode === 'walk') return
      const color = routeLookup[seg.mode]?.color ?? '#888'
      const isActive = tripStarted && i === activeSegmentIndex
      //where the rider changes buses, the stop's name is drawn with the change (see busChanges)
      const changesHere = !!selectedOption.segments[i + 1]?.transfer
      for (const [kind, name] of [['board', seg.boardStop], ['alight', seg.alightStop]] as const) {
        const stop = stopLookup[nodeKey(seg.mode, name)]
        if (!stop) continue
        features.push({
          type: 'Feature' as const,
          properties: {
            color, kind, isActive,
            name: (kind === 'alight' && changesHere) || (kind === 'board' && seg.transfer?.sameStop) ? '' : name,
          },
          geometry: { type: 'Point' as const, coordinates: [stop.coords[1], stop.coords[0]] },
        })
      }
    })
    return features.length ? { type: 'FeatureCollection' as const, features } : null
  }, [selectedOption, stopLookup, routeLookup, tripStarted, activeSegmentIndex])

  //the stops where the rider gets off one bus for another, and which buses those are
  const busChanges = useMemo(() => {
    const busOf = (id: string) => ({ name: routeLookup[id]?.name ?? id, color: routeLookup[id]?.color ?? '#888888' })
    return (selectedOption?.segments ?? []).flatMap((seg: any, i: number, segments: any[]) => {
      const next = segments[i + 1]
      const stop = next?.transfer && stopLookup[nodeKey(seg.mode, seg.alightStop)]
      return stop ? [{ name: seg.alightStop, coords: stop.coords, from: busOf(seg.mode), to: busOf(next.mode) }] : []
    })
  }, [selectedOption, stopLookup, routeLookup])

  //"best route", not "fastest": a walking minute counts four times over (walkPenalty 4 in
  //planTrip), so the first option will not send someone on an 8 minute walk to shave two off
  //the arrival. that is the trip a person would actually take, but it is not always the
  //soonest arrival, and calling it fastest promised something it deliberately does not do
  const optionLabel = (opt: any, i: number) => {
    if (i === 0) return 'Best route'
    if (opt.id === 'walk_only') return 'Walk only'
    if (opt.noCrossing && !opt.leastWalking) return 'No road crossing'
    return opt.leastWalking ? 'Least walking' : `Option ${i + 1}`
  }

  //the three ways to pick a time. tapping the one already chosen reopens its picker
  //the first bus of the day, from whichever route starts earliest. 6:00 today, with Blue out first
  //on a given day, from that day's runs - a route can start later on some days than others
  const firstBusMin = useMemo(() => {
    const starts = routes.filter((r: any) => r.isActive !== false && !r.outOfService).map((r: any) => r.runtime?.start ?? 390)
    return starts.length ? Math.min(...starts) : 390
  }, [routes])
  const firstBusOnDay = (day: number) => firstBusOn(routes, day) ?? firstBusMin

  //where the time picker starts. a little ahead of now while buses are running. outside service -
  //evening, overnight, the weekend - that would only plan a trip with no bus, so it starts at the
  //first bus on the next weekday instead (or this morning's, before service has begun). arrive by
  //gets an hour on top, since nobody can arrive anywhere by bus the moment the first one leaves
  const defaultTimeFor = (mode: 'leave' | 'arrive') => {
    const lead = mode === 'leave' ? 15 : 60
    const proposed = new Date(Date.now() + lead * 60000)
    const minute = proposed.getHours() * 60 + proposed.getMinutes()
    const running = servesDay(routes, proposed.getDay())
    if (running && minute >= firstBusOnDay(proposed.getDay()) && minute < SERVICE_END_MIN) return proposed

    const next = new Date(proposed)
    //today still counts if buses run today and the first one has not gone yet. otherwise the next
    //day with service - checked a week ahead at most, in case no route has any runs at all
    if (!(running && minute < firstBusOnDay(proposed.getDay()))) {
      let ahead = 0
      do next.setDate(next.getDate() + 1)
      while (!servesDay(routes, next.getDay()) && ++ahead < 7)
    }
    const start = firstBusOnDay(next.getDay()) + (mode === 'arrive' ? 60 : 0)
    next.setHours(Math.floor(start / 60), start % 60, 0, 0)
    return next
  }
  //Android has no one picker for a day and a time, that is iPhone only, so it asks for the day and
  //then the time. cancelling either one leaves the trip's time as it was
  const pickTimeOnAndroid = (from: Date) => {
    DateTimePickerAndroid.open({
      value: from,
      mode: 'date',
      minimumDate: new Date(), // Prevents planning trips in the past
      onValueChange: (_event, day) => {
        const picked = new Date(day)
        picked.setHours(from.getHours(), from.getMinutes(), 0, 0)
        DateTimePickerAndroid.open({
          value: picked,
          mode: 'time',
          onValueChange: (_timeEvent, time) => {
            picked.setHours(time.getHours(), time.getMinutes(), 0, 0)
            //the time picker cannot block an earlier time today, so one already gone becomes now
            setDepartAt(new Date(Math.max(picked.getTime(), Date.now())))
          },
        })
      },
    })
  }
  const chooseTimeMode = (mode: 'now' | 'leave' | 'arrive') => {
    if (mode === 'now') {
      setTimeMode('now')
      setDepartAt(null)
      setShowTimePicker(false)
      return
    }
    const at = departAt ?? defaultTimeFor(mode)
    if (timeMode !== mode) {
      setTimeMode(mode)
      //a time is needed straight away, or the planner would carry on planning for right now
      setDepartAt(at)
    }
    if (Platform.OS === 'android') pickTimeOnAndroid(at)
    else setShowTimePicker(true)
  }

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.background, paddingTop: insets.top }]} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      {/* Header. same shape as the routes tab - title left, help right, nothing else - so
          moving between the two tabs does not move the title across the screen */}
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>{tripStarted ? tripGreeting : greeting}</Text>
        <HelpButton topic="trip" />
      </View>
      {/* this screen already has its side padding */}
      <DataUpdatedNotice style={{ marginHorizontal: 0 }} />
      {/* only on a trip under way. while planning, every time is the timetable's anyway */}
      {tripStarted && <LiveBusNotice style={{ marginHorizontal: 0 }} />}

      {!tripStarted && (
        <>
          {/* One card for both ends of the trip, the way a ride app does it: a dot for where
              you are, a square for where you are going, joined by a line. These used to be two
              separate blocks with "From:" and "To:" labels above them and a swap arrow between
              - five stacked elements to say what a dot and a square say, and the arrow only
              ever looked like a button for something that was not there */}
          <View style={[styles.searchCard, { backgroundColor: theme.inputBackground }]}>
            {/* joins the two markers. behind the rows, so the text sits over it */}
            <View style={[styles.railLine, { backgroundColor: theme.border }]} />

            <View style={styles.searchRow}>
              <View style={[styles.originDot, { borderColor: theme.textMuted }]} />
              <TextInput
                accessibilityLabel="Starting point"
                value={origin}
                //typing means the box no longer holds a picked place. without this, a pick whose name
                //matched what was already typed left the flag set, and the next search was skipped
                onChangeText={(text) => { setOrigin(cleanText(text)); setOriginSelected(false) }}
                maxLength={MAX_SEARCH_LENGTH}
                //autocorrect off: ios commits a pending correction when the rider taps away, and that
                //late change overwrote the picked place's name with the corrected typing
                autoCorrect={false}
                spellCheck={false}
                onFocus={() => {
                  setActiveInput('origin')
                  finder.reset()
                  if (origin === 'Current location') setOrigin('')
                }}
                onBlur={() => {
                  //only let go if it is still this field's. when focus moves straight to the other
                  //field its onFocus may already have run, and that must not be undone
                  setActiveInput(cur => (cur === 'origin' ? null : cur))
                  if (!origin.trim()) setOrigin('Current location')
                }}
                placeholder={userLocation ? "From?" : "Getting location..."}
                placeholderTextColor={theme.textMuted}
                style={[styles.cardInput, { color: theme.text, fontWeight: origin === 'Current location' ? 'bold' : '500' }]}
              />
            </View>

            <View style={[styles.cardDivider, { backgroundColor: theme.border }]} />

            <View style={styles.searchRow}>
              <View style={[styles.destSquare, { backgroundColor: theme.text }]} />
              <TextInput
                ref={destinationInputRef}
                accessibilityLabel="Destination"
                value={destination}
                //see the From box: typing clears the picked flag, and autocorrect is off so a pending
                //correction cannot overwrite a picked place - which is why a tapped suggestion
                //sometimes left the To box holding what was typed instead
                onChangeText={(text) => { setDestination(cleanText(text)); setDestinationSelected(false) }}
                maxLength={MAX_SEARCH_LENGTH}
                autoCorrect={false}
                spellCheck={false}
                onFocus={() => { setActiveInput('destination'); finder.reset() }}
                onBlur={() => setActiveInput(cur => (cur === 'destination' ? null : cur))}
                placeholder="Where to?"
                placeholderTextColor={theme.textMuted}
                style={[styles.cardInput, { color: theme.text }]}
              />
              {/* start over. only once there is something to clear, so an untouched screen
                  has nothing in the field but the field */}
              {(destination.length > 0 || tripOptions.length > 0 || origin !== 'Current location') && (
                <Pressable onPress={resetPlanner} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear trip and start over">
                  <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel' }} tintColor={theme.textMuted} size={20} />
                </Pressable>
              )}
            </View>
          </View>

          {/* Suggestions and recents, under the card rather than inside a field. Only one field
              is being typed into at a time, so one list serves both */}
          <View style={styles.inputSection}>
            {/* only while a field has focus. activeInput is null once both are blurred */}
            {/* the list also shows when HCT's places had nothing, so the row offering every address is
                there to tap rather than an empty space */}
            {activeInput !== null && (suggestions.length > 0 || (finder.searched && !finder.searchedAddresses)) && (
              <View style={[styles.suggestBox, { backgroundColor: theme.backgroundElement }]}>
                {suggestions.map((s: any, i: number) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={s.full_address ? `${s.name}, ${s.full_address}` : s.name}
                    key={s.mapbox_id ?? s.id ?? i}
                    onPress={() => handleSuggestionPress(s)}
                    style={[styles.suggestRow, styles.recentRow, { borderBottomColor: theme.border }]}
                  >
                    {/* a stop looks like a stop, so "Walmart" the shop and "Walmart" the stop
                        outside it are not mistaken for each other */}
                    <SymbolView
                      name={s.kind === 'stop'
                        ? { ios: 'bus', android: 'directions_bus' }
                        : { ios: 'mappin.and.ellipse', android: 'location_on' }}
                      tintColor={theme.textMuted}
                      size={14}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.suggestName, { color: theme.text }]}>{s.name}</Text>
                      {!!s.full_address && <Text style={{ fontSize: 12, color: theme.textMuted }}>{s.full_address}</Text>}
                    </View>
                  </Pressable>
                ))}
                {suggestions.length === 0 && !finder.searchedAddresses && (
                  <Text style={[styles.suggestRow, { fontSize: 13, color: theme.textMuted, borderBottomColor: theme.border }]}>
                    No HCT places match that.
                  </Text>
                )}
                {finder.searched && !finder.searchedAddresses && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Not listed? Search all addresses"
                    onPress={searchAllAddresses}
                    style={[styles.suggestRow, styles.recentRow, { borderBottomColor: theme.border }]}
                  >
                    <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} tintColor={theme.textMuted} size={14} />
                    <Text style={[styles.suggestName, { color: theme.textMuted }]}>Not listed? Search all addresses</Text>
                  </Pressable>
                )}
              </View>
            )}
            {/* home and work, at the top of either field before anything is typed. set ones plan
                there in one tap; unset ones ask for the address */}
            {activeInput !== null && !(activeInput === 'origin' ? origin : destination).trim() && (
              <View style={[styles.suggestBox, { backgroundColor: theme.backgroundElement }]}>
                {SAVED_KINDS.map((kind: any) => {
                  const place = savedPlaces[kind as 'home' | 'work']
                  const label = SAVED_LABELS[kind as 'home' | 'work']
                  return (
                    <Pressable
                      key={kind}
                      accessibilityRole="button"
                      accessibilityLabel={place ? `${label}, ${place.address || place.name}` : `Set ${label.toLowerCase()}`}
                      accessibilityHint={place ? 'Long press to change or remove' : undefined}
                      accessibilityActions={place ? [{ name: 'longpress', label: `Change or remove ${label.toLowerCase()}` }] : undefined}
                      onAccessibilityAction={() => handleSavedOptions(kind)}
                      onPress={() => handleSavedPress(kind)}
                      onLongPress={place ? () => handleSavedOptions(kind) : undefined}
                      style={[styles.suggestRow, styles.recentRow, { borderBottomColor: theme.border }]}
                    >
                      <SymbolView
                        name={kind === 'home' ? { ios: 'house.fill', android: 'home' } : { ios: 'briefcase.fill', android: 'work' }}
                        tintColor={place ? theme.text : theme.textMuted}
                        size={14}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.suggestName, { color: theme.text }]}>{label}</Text>
                        <Text numberOfLines={1} style={{ fontSize: 12, color: theme.textMuted }}>
                          {place ? (place.address || place.name) : 'Tap to set'}
                        </Text>
                      </View>
                    </Pressable>
                  )
                })}
              </View>
            )}
            {/* before anything is typed: the last few places planned to, newest first. a star
                marks the ones this rider keeps coming back to */}
            {activeInput === 'destination' && !destination.trim() && recentDestinations.length > 0 && (
              <View style={[styles.suggestBox, { backgroundColor: theme.backgroundElement }]}>
                <View style={styles.recentHeader}>
                  <Text style={[styles.recentHeading, { color: theme.textMuted }]}>RECENT</Text>
                  <Pressable accessibilityRole="button" onPress={handleClearRecents} hitSlop={8} accessibilityLabel="Clear recent destinations">
                    <Text style={[styles.recentHeading, { color: theme.textMuted }]}>CLEAR</Text>
                  </Pressable>
                </View>
                {recentForDisplay(recentDestinations).map((place: any) => (
                  <Pressable
                    accessibilityRole="button"
                    key={`${place.id ?? place.name}-${place.lastUsed}`}
                    onPress={() => handleRecentPress(place)}
                    style={[styles.suggestRow, styles.recentRow, { borderBottomColor: theme.border }]}
                  >
                    <SymbolView
                      name={place.frequent
                        ? { ios: 'star.fill', android: 'star' }
                        : { ios: 'clock.arrow.circlepath', android: 'history' }}
                      tintColor={place.frequent ? '#FACC15' : theme.textMuted}
                      size={14}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.suggestName, { color: theme.text }]}>{place.name}</Text>
                      {!!place.address && (
                        <Text numberOfLines={1} style={{ fontSize: 12, color: theme.textMuted }}>{place.address}</Text>
                      )}
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {/* When: three separate choices, so the pill says which one is active and what it means.
              "Leave at 3:40" and "Arrive by 3:40" are very different promises */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 }}>
            {([
              ['now', 'Leave now', { ios: 'figure.walk.departure', android: 'directions_walk' }],
              ['leave', 'Leave at', { ios: 'clock.fill', android: 'schedule' }],
              ['arrive', 'Arrive by', { ios: 'flag.checkered', android: 'flag' }],
            ] as const).map(([mode, label, icon]) => {
              const selected = timeMode === mode
              const when = departAt
                ? `${dayNames[departAt.getDay()]} ${minutesToClockString(departAt.getHours() * 60 + departAt.getMinutes())}`
                : ''
              return (
                <Pressable
                  accessibilityRole="button"
                  key={mode}
                  onPress={() => chooseTimeMode(mode)}
                  accessibilityState={{ selected }}
                  style={[styles.modePill, { backgroundColor: selected ? theme.text : theme.backgroundElement }]}
                >
                  <SymbolView name={icon as any} tintColor={selected ? theme.background : theme.textMuted} size={14} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: selected ? theme.background : theme.text }}>
                    {selected && mode !== 'now' ? `${label} ${when}` : label}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          {/* The Native Picker. never shown on Android, which opens its own (see pickTimeOnAndroid) */}
          {showTimePicker && (
            <DateTimePicker
              value={departAt || new Date()}
              mode="datetime"
              display={Platform.OS === 'ios' ? 'compact' : 'default'}
              minimumDate={new Date()} // Prevents planning trips in the past
              onChange={(event, selectedDate) => {
                if (event.type === 'set' && selectedDate) {
                  setDepartAt(selectedDate)
                } else if (event.type === 'dismissed') {
                  setShowTimePicker(false)
                }
              }}
              style={{ alignSelf: 'flex-start', marginTop: 8, }}
              accentColor="#FF5733"
              themeVariant={isDark ? 'dark' : 'light'}
            />
          )}

          {noArriveByTrip && !noServiceDay && departAt && (
            <View style={[styles.weekendBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: status.warningText, textAlign: 'center' }}>
                Nothing gets you there by {minutesToClockString(departAt.getHours() * 60 + departAt.getMinutes())}
              </Text>
              <Text style={{ fontSize: 12, color: status.warningText, opacity: 0.85, textAlign: 'center', marginTop: 4 }}>
                No bus, or short walk, arrives in time. Try a later arrival time.
              </Text>
            </View>
          )}

          {nextBusMin !== null && !noServiceDay && (
            <View style={[styles.weekendBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: status.warningText, textAlign: 'center' }}>The next bus for this trip leaves at {minutesToClockString(nextBusMin)}</Text>
              <Text style={{ fontSize: 12, color: status.warningText, opacity: 0.85, textAlign: 'center', marginTop: 4 }}>
                To see the trip, tap Leave at and pick a time closer to then.
              </Text>
            </View>
          )}

          {longWalkOnly && !noServiceDay && (
            <View style={[styles.weekendBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: status.warningText, textAlign: 'center' }}>No route without a long walk</Text>
              <Text style={{ fontSize: 12, color: status.warningText, opacity: 0.85, textAlign: 'center', marginTop: 4 }}>
                Every route we found needs a walk of more than {MAX_WALK_SEGMENT_MIN} minutes. Try a stop nearer to you, or a closer destination.
              </Text>
            </View>
          )}

          {outOfArea && !noServiceDay && (
            <View style={[styles.weekendBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: status.warningText, textAlign: 'center' }}>Outside the HCTGo area</Text>
              <Text style={{ fontSize: 12, color: status.warningText, opacity: 0.85, textAlign: 'center', marginTop: 4 }}>
                Hub City Transit runs in Hattiesburg. One end of this trip has no stop within a {MAX_WALK_SEGMENT_MIN} minute walk.
              </Text>
            </View>
          )}

          {pastService && !noServiceDay && (
            <View style={[styles.weekendBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: status.warningText, textAlign: 'center' }}>No more buses today</Text>
              <Text style={{ fontSize: 12, color: status.warningText, opacity: 0.85, textAlign: 'center', marginTop: 4 }}>
                Trips can't run past {minutesToClockString(SERVICE_END_MIN)}. Try leaving earlier, or pick another day.
              </Text>
            </View>
          )}

          {noServiceDay && (
            <View style={[styles.weekendBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: status.warningText, textAlign: 'center' }}>No bus service {departAt ? `on ${dayNames[planDay]}` : 'today'}</Text>
              <Text style={{ fontSize: 12, color: status.warningText, opacity: 0.85, textAlign: 'center', marginTop: 4 }}>Pick another day to plan a trip</Text>
            </View>
          )}
        </>
      )}

      {/* Map */}
      <View style={[styles.mapWrap, tripStarted && { height: 520 }]}>
        <MapboxGL.MapView
          ref={mapRef}
          style={styles.map}
          styleURL={mapStyleURL}
          {...MAP_ORNAMENTS}
          onPress={() => { if (pickedStop) setPickedStop(null) }}
          onMapIdle={(state) => {
            if (!tripStarted || !tripBounds || !cameraRef.current) return
            const [lng, lat] = state.properties.center
            if (lng < tripBounds[0] || lng > tripBounds[2] || lat < tripBounds[1] || lat > tripBounds[3]) {
              const centerLng = (tripBounds[0] + tripBounds[2]) / 2
              const centerLat = (tripBounds[1] + tripBounds[3]) / 2
              cameraRef.current.flyTo([centerLng, centerLat], 300)
            }
          }}
        >
          <MapboxGL.Camera
            ref={cameraRef}
            defaultSettings={{ centerCoordinate: [-89.2903, 31.3271], zoomLevel: 12 }}
          />
          <MapboxGL.UserLocation />

          {/* Trip lines: one source for the rides, one for the walks, both always mounted */}
          <MapboxGL.ShapeSource id="trip-rides" shape={tripLineGeoJSON.ride}>
            <MapboxGL.LineLayer
              id="trip-ride-line"
              style={{
                lineColor: ['get', 'color'],
                lineWidth: ['get', 'width'],
                lineOpacity: ['get', 'opacity'],
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </MapboxGL.ShapeSource>
          <MapboxGL.ShapeSource id="trip-walks" shape={tripLineGeoJSON.walk}>
            <MapboxGL.LineLayer
              id="trip-walk-line"
              style={{
                lineColor: ['get', 'color'],
                lineWidth: ['get', 'width'],
                lineOpacity: ['get', 'opacity'],
                lineDasharray: [2, 2],
              }}
            />
          </MapboxGL.ShapeSource>

          {/* Every stop the bus calls at along the way. declared after the segment lines so it
              draws on top of them - mapbox paints layers in declaration order, and dots sitting
              under the route line read as part of it rather than as stops */}
          {intermediateStopGeoJSON && (
            <MapboxGL.ShapeSource id="intermediate-stops" shape={intermediateStopGeoJSON}>
              <MapboxGL.CircleLayer
                id="intermediate-stops-layer"
                style={{
                  circleRadius: 4,
                  circleColor: ['case', ['get', 'passed'], '#94a3b8', '#ffffff'],
                  circleStrokeColor: ['case', ['get', 'passed'], '#94a3b8', ['get', 'color']],
                  circleStrokeWidth: 2,
                  circleOpacity: ['case', ['get', 'passed'], 0.45, 1],
                  circleStrokeOpacity: ['case', ['get', 'passed'], 0.45, 1],
                }}
              />
            </MapboxGL.ShapeSource>
          )}

          {/* the other stops this bus can be caught at, during the walk only. hollow grey when the bus
              would be gone before the rider got there, so they can see why it is not offered */}
          {otherStops.length > 0 && (
            <MapboxGL.ShapeSource
              id="switch-stops"
              shape={otherStopsGeoJSON}
              hitbox={{ width: 24, height: 24 }}
              onPress={(e: any) => {
                const id = e.features?.[0]?.properties?.id
                setPickedStop(otherStops.find((c: any) => c.stopId === id) ?? null)
              }}
            >
              <MapboxGL.CircleLayer
                id="switch-stops-layer"
                style={{
                  circleRadius: 6,
                  circleColor: ['case', ['get', 'catchable'], '#ffffff', '#94a3b8'],
                  circleStrokeColor: ['case', ['get', 'catchable'], ['get', 'color'], '#94a3b8'],
                  circleStrokeWidth: 3,
                  circleOpacity: ['case', ['get', 'catchable'], 1, 0.5],
                }}
              />
            </MapboxGL.ShapeSource>
          )}

          {/* the tapped stop, in the same kind of card the home map opens for a stop */}
          {pickedStop && (
            <MapboxGL.MarkerView
              key={`switch-${pickedStop.stopId}`}
              id={`switch-${pickedStop.stopId}`}
              coordinate={[pickedStop.coords[1], pickedStop.coords[0]]}
              anchor={{ x: 0.5, y: 1.15 }}
            >
              <View style={[styles.stopPopup, { backgroundColor: theme.backgroundElement }]}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>{pickedStop.name}</Text>
                <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>
                  {pickedStop.walkMin} min walk · {pickedStop.catchable
                    ? `bus there ${minutesToClockString(pickedStop.busAtMin)}`
                    : `bus leaves ${minutesToClockString(pickedStop.busAtMin)}, too soon`}
                </Text>
                {pickedStop.catchable && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Catch the bus at ${pickedStop.name} instead`}
                    onPress={() => reboard(pickedStop, false)}
                    style={[styles.actionBtn, { flex: 0, backgroundColor: '#3B82F6', marginTop: 10, paddingVertical: 9 }]}
                  >
                    <Text style={[styles.actionText, { color: '#ffffff', fontSize: 13 }]}>Catch it here</Text>
                  </Pressable>
                )}
              </View>
            </MapboxGL.MarkerView>
          )}

          {/* Where the trip starts. The destination has had a flag since the beginning, but
              the other end of the line was only ever the blue dot of the rider's own location -
              and on a planned trip that starts somewhere they typed, there was nothing at all */}
          {destinationCoords.length === 2 && (originCoords || userLocation) && (
            <MapboxGL.MarkerView
              id="origin-pin"
              coordinate={[(originCoords || userLocation)![1], (originCoords || userLocation)![0]]}
              anchor={{ x: 0.5, y: 1 }}
              allowOverlap
            >
              <View style={styles.destPin}>
                {/* hollow, against the destination's solid flag: one is where you are, the
                    other is where you are going */}
                <View style={styles.startPinHead}>
                  <View style={styles.startPinDot} />
                </View>
                <View style={styles.destPinTail} />
              </View>
            </MapboxGL.MarkerView>
          )}

          {/* Destination pin — the walk legs end somewhere with no stop marker of its
              own, so without this there's nothing telling the rider where to stop */}
          {destinationCoords.length === 2 && (
            <MapboxGL.MarkerView
              id="destination-pin"
              coordinate={[destinationCoords[1], destinationCoords[0]]}
              anchor={{ x: 0.5, y: 1 }}
              allowOverlap
            >
              <View style={styles.destPin}>
                <View style={styles.destPinHead}>
                  <SymbolView name={{ ios: 'flag.fill', android: 'flag' }} tintColor="#ffffff" size={13} />
                </View>
                <View style={styles.destPinTail} />
              </View>
            </MapboxGL.MarkerView>
          )}

          {/* Board and alight points for each bus leg */}
          {rideStopGeoJSON && (
            <MapboxGL.ShapeSource id="ride-stops" shape={rideStopGeoJSON}>
              <MapboxGL.CircleLayer
                id="ride-stop-marker"
                style={{
                  //the leg you're actually riding gets the slightly bigger marker
                  circleRadius: ['case', ['get', 'isActive'], 7.5, 6],
                  circleColor: '#ffffff',
                  circleStrokeColor: ['get', 'color'],
                  circleStrokeWidth: ['case', ['get', 'isActive'], 3, 2],
                }}
              />
              {/* the same name style as the route page and home map, so it reads on the dark map too.
                  pushed a little lower: these markers are bigger than a route's stop dots */}
              <MapboxGL.SymbolLayer
                id="ride-stop-label"
                style={{ ...stopLabelStyle(isDark), textOffset: [0, 1.4] }}
              />
            </MapboxGL.ShapeSource>
          )}

          {/* Where to change buses, as Green → Red under the stop's name. allowOverlap, or a phone
              hides whichever of these and the two pins is drawn over another */}
          {busChanges.map((change: any) => (
            <MapboxGL.MarkerView
              key={`change-${change.from.name}-${change.to.name}-${change.name}`}
              id={`change-${change.from.name}-${change.to.name}-${change.name}`}
              coordinate={[change.coords[1], change.coords[0]]}
              anchor={{ x: 0.5, y: 0 }}
              allowOverlap
            >
              <BusChangeLabel name={change.name} from={change.from} to={change.to} isDark={isDark} />
            </MapboxGL.MarkerView>
          ))}

          {/* Trip route buses */}
          {showPlanBuses && tripRouteBuses.length > 0 && (
            <MapboxGL.ShapeSource id="trip-buses" shape={tripBusGeoJSON}>
              <MapboxGL.CircleLayer
                id="trip-buses-ring"
                style={{ circleRadius: 14, circleColor: 'rgba(59,130,246,0.15)', circleStrokeWidth: 0 }}
              />
              <MapboxGL.CircleLayer
                id="trip-buses-dot"
                style={{ circleRadius: 8, circleColor: ['get', 'color'], circleStrokeColor: '#ffffff', circleStrokeWidth: 2 }}
              />
            </MapboxGL.ShapeSource>
          )}
        </MapboxGL.MapView>
        <MapControls mapRef={mapRef} cameraRef={cameraRef} onReset={resetCamera} />
      </View>

      {!tripStarted && (
        <>
          {/* home, work and recent places, as one list under the map until a destination is chosen.
              a list rather than a row of pills: pills cut long names short and hid most of the row off
              the side of the screen, and an address under each name tells two of a chain apart. it
              borrows the From and To card's look, so the two read as one piece. pressing a place goes
              through handleSavedPress or handleRecentPress, which put its name in the destination box
              and plan from the current origin straight away. home and work are always there, so setting
              them is never more than a tap away - an unset one reads "Set home" rather than hiding */}
          {!destination.trim() && tripOptions.length === 0 && (
            <View style={{ marginTop: 16 }}>
              <View style={styles.placeListHeader}>
                <Text style={[styles.recentHeading, { color: theme.textMuted }]}>
                  {recentDestinations.length > 0 ? 'SAVED AND RECENT' : 'SAVED'}
                </Text>
                {recentDestinations.length > 0 && (
                  <Pressable accessibilityRole="button" onPress={handleClearRecents} hitSlop={8} accessibilityLabel="Clear recent destinations">
                    <Text style={[styles.recentHeading, { color: theme.textMuted }]}>CLEAR RECENT</Text>
                  </Pressable>
                )}
              </View>
              <View style={[styles.searchCard, { backgroundColor: theme.inputBackground }]}>
                {[
                  ...SAVED_KINDS.map((kind: any) => ({ kind, place: savedPlaces[kind as 'home' | 'work'] })),
                  ...recentForDisplay(recentDestinations).map((place: any) => ({ kind: 'recent', place })),
                ].map(({ kind, place }: any, i: number) => {
                  const saved = kind !== 'recent'
                  const label = saved ? SAVED_LABELS[kind as 'home' | 'work'] : place.name
                  const icon = kind === 'home'
                    ? { ios: 'house.fill', android: 'home' }
                    : kind === 'work'
                      ? { ios: 'briefcase.fill', android: 'work' }
                      : place.frequent
                        ? { ios: 'star.fill', android: 'star' }
                        : { ios: 'clock.arrow.circlepath', android: 'history' }
                  const tint = kind === 'recent' && place.frequent ? '#FACC15' : (place ? theme.text : theme.textMuted)
                  //the second line: where it is. an unset home or work says what a tap does instead
                  const detail = place ? (place.address || (saved ? place.name : '')) : 'Tap to set'
                  return (
                    <View key={saved ? `saved-${kind}` : `recent-${place.id ?? place.name}-${place.lastUsed}`}>
                      {i > 0 && <View style={[styles.placeListDivider, { backgroundColor: theme.border }]} />}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={saved
                          ? (place ? `Plan a trip to ${label.toLowerCase()}, ${detail}` : `Set ${label.toLowerCase()}`)
                          : `Plan a trip to ${label}${detail ? `, ${detail}` : ''}`}
                        accessibilityHint={saved && place ? 'Long press to change or remove' : undefined}
                        accessibilityActions={saved && place ? [{ name: 'longpress', label: `Change or remove ${label.toLowerCase()}` }] : undefined}
                        onAccessibilityAction={saved ? () => handleSavedOptions(kind) : undefined}
                        onPress={() => (saved ? handleSavedPress(kind) : handleRecentPress(place))}
                        onLongPress={saved && place ? () => handleSavedOptions(kind) : undefined}
                        style={styles.placeListRow}
                      >
                        <View style={styles.placeListIcon}>
                          <SymbolView name={icon as any} tintColor={tint} size={16} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text numberOfLines={1} style={[styles.placeListName, { color: place ? theme.text : theme.textMuted }]}>
                            {saved && !place ? `Set ${label.toLowerCase()}` : label}
                          </Text>
                          {!!detail && (
                            <Text numberOfLines={1} style={{ fontSize: 12.5, color: theme.textMuted, marginTop: 2 }}>{detail}</Text>
                          )}
                        </View>
                        <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} tintColor={theme.textMuted} size={12} />
                      </Pressable>
                    </View>
                  )
                })}
              </View>
              {/* the long press is not something anyone guesses, so it is said once a place is set */}
              {(savedPlaces.home || savedPlaces.work) && (
                <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 6 }}>
                  Press and hold Home or Work to change it, or go to Settings.
                </Text>
              )}
            </View>
          )}

          {/* Option pills */}
          {tripOptions.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.optionRow}>
              {tripOptions.map((opt: any, i: number) => {
                const routeNames = [...new Set(opt.segments.filter((s: any) => s.mode !== "walk").map((s: any) => s.mode))]
                  .map((m: any) => routeLookup[m]?.name ?? m)
                const longestWalk = Math.max(0, ...opt.segments.filter((s: any) => s.mode === 'walk').map((s: any) => s.minutes))
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={opt.id ?? i}
                    onPress={() => setActiveIndex(i)}
                    accessibilityState={{ selected: activeIndex === i }}
                    style={[styles.optionPill, activeIndex === i
                      ? { backgroundColor: theme.text, borderColor: theme.text }
                      : { backgroundColor: theme.background, borderColor: theme.border },
                    ]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '500', opacity: 0.7, color: activeIndex === i ? theme.background : theme.text }}>
                      {optionLabel(opt, i)}
                    </Text>
                    <Text style={{ fontSize: 20, fontWeight: 'bold', color: activeIndex === i ? theme.background : theme.text }}>
                      {opt.totalMin} min
                    </Text>
                    {timeMode === 'arrive' && opt.leaveByMin != null && (
                      <Text style={{ fontSize: 11, fontWeight: '600', color: activeIndex === i ? theme.background : theme.text }}>
                        Leave {minutesToClockString(opt.leaveByMin)} · Arrive {opt.arriveBy}
                      </Text>
                    )}
                    <Text style={{ fontSize: 11, opacity: 0.7, color: activeIndex === i ? theme.background : theme.text }}>
                      {routeNames.length ? routeNames.join(', ') : 'Walk only'}
                    </Text>
                    {/* a walk past the ordinary limit is said before the trip is picked */}
                    {routeNames.length > 0 && longestWalk > USUAL_FINAL_WALK_MIN && (
                      <Text style={{ fontSize: 10, fontWeight: '700', marginTop: 2, opacity: 0.7, color: activeIndex === i ? theme.background : theme.text }}>
                        {longestWalk} MIN WALK
                      </Text>
                    )}
                    {/* only worth saying on the best route - on an option of its own it is
                        already the label */}
                    {opt.crossesRoad && (
                      <Text style={{ fontSize: 10, fontWeight: '700', marginTop: 2, opacity: 0.7, color: activeIndex === i ? theme.background : theme.text }}>
                        CROSSES A ROAD
                      </Text>
                    )}
                    {opt.noCrossing && i === 0 && !opt.crossesRoad && (
                      <Text style={{ fontSize: 10, fontWeight: '700', marginTop: 2, opacity: 0.7, color: activeIndex === i ? theme.background : theme.text }}>
                        NO ROAD CROSSING
                      </Text>
                    )}
                    {opt.leastWalking && i === 0 && (
                      <Text style={{ fontSize: 10, fontWeight: '700', marginTop: 2, opacity: 0.7, color: activeIndex === i ? theme.background : theme.text }}>
                        LEAST WALKING
                      </Text>
                    )}
                  </Pressable>
                )
              })}
            </ScrollView>
          )}

          {/* the plan itself, always open: it is what the rider came to this screen to read.
              keyed by option so a leg opened on one route is not left open on the next */}
          {selectedOption && (
            <View style={styles.itinerary}>
              <TripItinerary
                key={selectedOption.id}
                option={selectedOption}
                routeLookup={routeLookup}
                originName={origin}
                destinationName={destination}
                leaveAtMin={plannedLeaveMin}
              />
            </View>
          )}

          {/* a plan only: no Start Trip, just when it can be started. while service is halted nobody
              knows when that is, so no bus time is promised */}
          {selectedOption && !canStartTrip && (
            <View style={[styles.navCard, { backgroundColor: theme.backgroundElement, marginTop: 16 }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: theme.text }}>
                {serviceHalted ? 'You can’t start this trip right now' : laterPlanWords}
              </Text>
              <Text style={{ fontSize: 13, color: theme.textSecondary, marginTop: 4 }}>
                {serviceHalted
                  ? 'Service is stopped, so this is a plan only, using the normal timetable. You can start a trip once buses are running again.'
                  : 'Buses are not running right now, so this is a plan only. You can start a trip once service begins.'}
              </Text>
            </View>
          )}

          {/* Start Trip */}
          {selectedOption && canStartTrip && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                //snapshot before flipping the flag - after this the planner can do what it likes
                setActiveTrip(liveSelectedOption)
                setTripGreeting(TRIP_GREETINGS[tripGreetingIndex++ % TRIP_GREETINGS.length])
                setTripStarted(true)
                prepareTripAlerts()
                setActiveSegmentIndex(0)
              }}
              style={[styles.tripBtn, styles.tripBtnStart]}
            >
              <SymbolView name={{ ios: 'play.fill', android: 'play_arrow' }} tintColor="#fff" size={18} />
              <Text style={styles.tripBtnText}>Start Trip</Text>
            </Pressable>
          )}
        </>
      )}

      {/* Live nav card */}
      {tripStarted && selectedOption && (
        <View style={{ marginTop: 16, gap: 12 }}>
          {/* no outline, like the rest of the app: a tinted panel, a heavy title, the live parts as
              tinted pills, and buttons that are filled rather than boxed */}
          <View style={[styles.navCard, { backgroundColor: theme.backgroundElement }]}>
            {/* one bar per step, coloured like the line it is - grey for a walk, the route's colour
                for a bus - so how far along the trip is reads without counting */}
            <View style={styles.stepBars} accessible={false}>
              {selectedOption.segments.map((seg: any, i: number) => (
                <View
                  key={i}
                  style={[styles.stepBar, {
                    flex: i === activeSegmentIndex ? 2 : 1,
                    backgroundColor: seg.mode === 'walk' ? theme.textMuted : (routeLookup[seg.mode]?.color ?? '#888'),
                    opacity: i === activeSegmentIndex ? 1 : i < activeSegmentIndex ? 0.35 : 0.15,
                  }]}
                />
              ))}
            </View>

            <View style={styles.stepHeader}>
              <Text style={[styles.stepLabel, { color: theme.textMuted }]}>
                STEP {activeSegmentIndex + 1} OF {selectedOption.segments.length}
              </Text>
              {proximityStatus?.type === 'arrived' && (
                <View style={[styles.pill, { marginTop: 0, backgroundColor: status.successBg }]}>
                  <Text style={[styles.pillText, { color: status.successText }]}>Arrived</Text>
                </View>
              )}
            </View>

            {activeSegment?.mode === 'walk' ? (
              <View>
                {/* walk destinations are mapbox place names and get long, so the title wraps
                    rather than running off the card */}
                <Text style={[styles.stepTitle, { color: theme.text }]}>
                  Walk to {activeSegment.to === 'DESTINATION' ? 'your destination' : activeSegment.to}
                </Text>
                <Text style={[styles.stepMeta, { color: theme.textMuted }]}>
                  {activeSegment.minutes} min walk
                </Text>
                {/* the bus waiting at the end of this walk, so the rider knows whether to hurry */}
                {busETA && boardingSegment && (
                  <View style={[styles.pill, { backgroundColor: '#3B82F61F' }]}>
                    <SymbolView name={{ ios: 'bus.fill', android: 'directions_bus' }} tintColor="#3B82F6" size={14} />
                    <Text style={[styles.pillText, { color: '#3B82F6' }]}>
                      {busETA.wrapped
                        ? `Next ${routeLabel(routeLookup[boardingSegment.mode])} ~${busETA.minutes} min`
                        : `${routeLabel(routeLookup[boardingSegment.mode])} ~${busETA.minutes} min from ${boardingSegment.boardStop}`}
                    </Text>
                  </View>
                )}
              </View>
            ) : (
              <View>
                {/* only until they are aboard - after that the change is behind them */}
                {!isRiding && transferLine(activeSegment) && (
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#3B82F6', marginBottom: 4 }}>
                    {transferLine(activeSegment)}
                  </Text>
                )}
                {/* the route the way the Routes tab names it: its colour and its own lettering */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={[styles.stepDot, { backgroundColor: routeLookup[activeSegment?.mode]?.color ?? '#888' }]} />
                  <Text style={[styles.stepRoute, { color: theme.text }]} numberOfLines={1}>
                    {routeLabel(routeLookup[activeSegment?.mode])}
                  </Text>
                </View>
                <Text style={[styles.stepMeta, { color: theme.textMuted }]}>
                  {activeSegment?.stops?.length - 1} stops to {activeSegment?.alightStop} · {activeSegment?.minutes} min
                </Text>
                {/* only meaningful before boarding — once aboard, the stop count below is the useful number */}
                {busETA && !isRiding && (
                  <View style={[styles.pill, { backgroundColor: '#3B82F61F' }]}>
                    <SymbolView name={{ ios: 'bus.fill', android: 'directions_bus' }} tintColor="#3B82F6" size={14} />
                    <Text style={[styles.pillText, { color: '#3B82F6' }]}>
                      {busETA.wrapped ? `Next bus ~${busETA.minutes} min` : `Bus ~${busETA.minutes} min away`}
                    </Text>
                  </View>
                )}
                {isRiding && (
                  <View style={[styles.pill, { backgroundColor: '#16A34A1F' }]}>
                    <SymbolView name={{ ios: 'bus.fill', android: 'directions_bus' }} tintColor="#16A34A" size={14} />
                    <Text style={[styles.pillText, { color: '#16A34A' }]}>
                      {liveArrival
                        ? `On board · off ~${minutesToClockString(liveArrival.arriveMin)}`
                          + (Math.abs(liveArrival.earlyBy) >= 2
                            ? ` (${Math.abs(liveArrival.earlyBy)} min ${liveArrival.earlyBy > 0 ? 'early' : 'late'})`
                            : '')
                        : 'On board'}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {proximityStatus && ['getOff', 'getOffSoon', 'arrived'].includes(proximityStatus.type) && (
              <View style={[styles.proximityAlert, {
                backgroundColor: proximityStatus.type === 'arrived' ? status.successBg
                  : proximityStatus.type === 'getOff' ? status.dangerBg : status.warningBg,
              }]}>
                <Text style={[styles.proximityText, {
                  color: proximityStatus.type === 'arrived' ? status.successText
                    : proximityStatus.type === 'getOff' ? status.dangerText : status.warningText,
                }]}>
                  {proximityStatus.message}
                </Text>
              </View>
            )}

            {/* alignItems flex-start rather than center so the icon stays level with the first
                line once the text wraps onto a second one */}
            {proximityStatus?.type === 'riding' && (
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 12 }}>
                <SymbolView name={{ ios: 'location.fill', android: 'location_on' }} tintColor={theme.textMuted} size={12} />
                {/* carries the alight stop name, which is long often enough to need wrapping */}
                <Text style={{ flex: 1, fontSize: 14, lineHeight: 19, color: theme.textMuted }}>
                  {proximityStatus.message}
                </Text>
              </View>
            )}

            {/* standing at a different stop this bus calls at - see reboard */}
            {standingAt && activeSegment?.mode === 'walk' && (
              <View style={[styles.offer, { backgroundColor: '#3B82F61F' }]}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>
                  You're at {standingAt.name}
                </Text>
                <Text style={{ fontSize: 13, color: theme.textMuted, marginTop: 2 }}>
                  The same bus stops here at {minutesToClockString(standingAt.busAtMin)}.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => reboard(standingAt, true)}
                  style={[styles.actionBtn, { backgroundColor: '#3B82F6', marginTop: 10 }]}
                >
                  <Text style={[styles.actionText, { color: '#ffffff' }]}>Catch it here</Text>
                </Pressable>
              </View>
            )}

            {/* getting past a walk to a stop by hand - see skipWalk. only on a walk with a bus after
                it; the walk to the destination ends the trip and has nothing to skip to */}
            {activeSegment?.mode === 'walk' && boardingLeg === activeSegmentIndex + 1 && (
              <View style={styles.actionRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Moves the trip on to waiting for the bus"
                  onPress={() => skipWalk(false)}
                  style={[styles.actionBtn, { backgroundColor: theme.background }]}
                >
                  <Text style={[styles.actionText, { color: theme.text }]}>I'm at the stop</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Skips the walk and follows the ride from here"
                  onPress={() => skipWalk(true)}
                  style={[styles.actionBtn, { backgroundColor: theme.background }]}
                >
                  <Text style={[styles.actionText, { color: theme.text }]}>I'm already on the bus</Text>
                </Pressable>
              </View>
            )}

            {/* boarding control — confirms or corrects whatever was inferred. back to walking sits
                beside it until the rider is aboard, for an "I'm at the stop" pressed by mistake */}
            {activeSegment?.mode !== 'walk' && (
              <View style={styles.actionRow}>
                {canGoBackToWalk && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityHint="Goes back to the walk to the stop"
                    onPress={backToWalk}
                    style={[styles.actionBtn, { backgroundColor: theme.background }]}
                  >
                    <Text style={[styles.actionText, { color: theme.text }]}>Back to walking</Text>
                  </Pressable>
                )}
                {canGetOffBus ? (
                  //at the stop they get off at, the choice that matters is getting off, not
                  //correcting whether they boarded
                  <Pressable
                    accessibilityRole="button"
                    accessibilityHint="Moves the trip on to the next part of the journey"
                    onPress={getOffBus}
                    style={[styles.actionBtn, { backgroundColor: theme.text }]}
                  >
                    <Text style={[styles.actionText, { color: theme.background }]}>I'm off the bus</Text>
                  </Pressable>
                ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const riding = !isRiding
                    setRidingOverride(riding)
                    setBoardedAt(riding ? Date.now() : null)
                    //"not on the bus" undoes an "already on the bus" from the walk, and boarding after
                    //that has a real time again
                    setJoinedMidRide(false)
                  }}
                  style={[styles.actionBtn, { backgroundColor: isRiding ? theme.background : theme.text }]}
                >
                  <Text style={[styles.actionText, { color: isRiding ? theme.textMuted : theme.background }]}>
                    {isRiding ? "Not on the bus?" : "I'm on the bus"}
                  </Text>
                </Pressable>
                )}
              </View>
            )}

            {/* other stops the same bus calls at, for a rider who would rather board somewhere else -
                closer, a bench, a stop back the way they came. closed until asked for */}
            {otherStops.length > 0 && (
              <View style={{ marginTop: 16 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showOtherStops }}
                  onPress={() => setShowOtherStops((v) => !v)}
                  style={styles.stepHeader}
                >
                  <Text style={[styles.stepLabel, { color: theme.textMuted }]}>CATCH IT SOMEWHERE ELSE</Text>
                  <SymbolView
                    name={{ ios: showOtherStops ? 'chevron.up' : 'chevron.down', android: showOtherStops ? 'expand_less' : 'expand_more' }}
                    tintColor={theme.textMuted}
                    size={14}
                  />
                </Pressable>
                {showOtherStops && otherStops.slice(0, 5).map((c: any, i: number) => (
                  <Pressable
                    key={c.stopId}
                    accessibilityRole="button"
                    disabled={!c.catchable}
                    onPress={() => confirmReboard(c)}
                    style={[styles.stopChoice, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '600', color: c.catchable ? theme.text : theme.textMuted }} numberOfLines={2}>
                        {c.name}
                      </Text>
                      <Text style={{ fontSize: 13, color: theme.textMuted, marginTop: 2 }}>
                        {c.walkMin} min walk · {c.catchable
                          ? `bus there ${minutesToClockString(c.busAtMin)}`
                          : `bus leaves ${minutesToClockString(c.busAtMin)}, too soon`}
                      </Text>
                    </View>
                    {c.catchable && (
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#3B82F6' }}>Switch</Text>
                    )}
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {/* the whole plan, drawn the way it was before departure. the nav card only ever shows
              the current leg, so this is where the rider re-checks the rest of the trip */}
          <Text style={[styles.planHeading, { color: theme.textMuted }]}>FULL ROUTE</Text>
          <TripItinerary
            option={selectedOption}
            routeLookup={routeLookup}
            originName={origin}
            destinationName={destination}
            activeIndex={activeSegmentIndex}
            subProgress={activeSubStepProgress}
          />

          <Pressable
            accessibilityRole="button"
            onPress={endTrip}
            style={[styles.tripBtn, styles.tripBtnEnd]}
          >
            <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel' }} tintColor="#fff" size={18} />
            <Text style={styles.tripBtnText}>End Trip</Text>
          </Pressable>
        </View>
      )}

      {/* names the buses in the trip on screen, never where it starts or ends */}
      <ReportLink routes={tripRouteIds} />
    </ScrollView>
  )
}

//one row of the search card, and the dot or square that marks it
const ROW_HEIGHT = 48
//how long before the day's first bus a trip can be started, so a rider can walk out to catch it
//(see serviceNow)
const START_BEFORE_FIRST_BUS_MIN = 30
const MARKER_SIZE = 9

const styles = StyleSheet.create({
  //horizontal padding only. the vertical padding used to push the header 20px below the safe
  //area, while Bus Routes and Home start theirs at 16 - so the title jumped as you changed tab
  container: { flex: 1, paddingHorizontal: 20 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, marginBottom: 4 },
  headerTitle: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  inputSection: { paddingHorizontal: 0 },
  //the two fields as one block. ROW_HEIGHT is fixed so the line joining the markers can be
  //placed against it rather than measured at runtime
  searchCard: { borderRadius: 16, paddingVertical: 4, overflow: 'hidden' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, height: ROW_HEIGHT },
  cardInput: { flex: 1, fontSize: 16, fontWeight: '500', paddingVertical: 0 },
  //the divider stops short of the markers, so the line between them runs unbroken
  cardDivider: { height: 1, marginLeft: 16 + MARKER_SIZE + 14 },
  originDot: { width: MARKER_SIZE, height: MARKER_SIZE, borderRadius: MARKER_SIZE / 2, borderWidth: 2 },
  destSquare: { width: MARKER_SIZE, height: MARKER_SIZE, borderRadius: 2 },
  railLine: {
    position: 'absolute',
    width: 1,
    left: 16 + MARKER_SIZE / 2,
    top: 4 + ROW_HEIGHT / 2,
    height: ROW_HEIGHT + 1,
  },
  suggestBox: { borderRadius: 12, marginTop: 4, overflow: 'hidden' },
  suggestRow: { padding: 12, borderBottomWidth: 1 },
  suggestName: { fontWeight: '500', fontSize: 14 },
  recentHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 },
  recentHeading: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  //the saved and recent list under the map, built to match the From and To card above it
  placeListHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  placeListRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10, minHeight: ROW_HEIGHT + 8 },
  //wide enough for an icon, where the card above has its small dot and square
  placeListIcon: { width: 18, alignItems: 'center' },
  placeListName: { fontSize: 16, fontWeight: '500' },
  placeListDivider: { height: 1, marginLeft: 16 + 18 + 14 },
  modePill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999 },
  timePill: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, marginTop: 12 },
  timePickerBox: { marginTop: 8, padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
  dayPill: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  timeStepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8 },
  stepBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  mapWrap: { height: 400, borderRadius: 12, overflow: 'hidden', marginTop: 16 },
  map: { flex: 1 },
  optionRow: { gap: 8, paddingVertical: 12 },
  optionPill: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, borderWidth: 1, minWidth: 120 },
  itinerary: { marginTop: 16 },
  tripBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 20, paddingVertical: 14, borderRadius: 16 },
  tripBtnStart: { backgroundColor: '#3B82F6' },
  tripBtnEnd: { backgroundColor: '#EF4444' },
  tripBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  weekendBanner: { marginTop: 16, padding: 16, borderRadius: 16, borderWidth: 1 },
  navCard: { padding: 18, borderRadius: 20 },
  stepBars: { flexDirection: 'row', gap: 4, marginBottom: 14 },
  stepBar: { height: 4, borderRadius: 2 },
  stepHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  stepLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 1.5 },
  stepTitle: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  stepRoute: { flex: 1, fontSize: 22, fontFamily: fonts.heading4 },
  stepDot: { width: 18, height: 18, borderRadius: 6 },
  stepMeta: { fontSize: 14, marginTop: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, marginTop: 10 },
  pillText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 999, alignItems: 'center' },
  actionText: { fontSize: 14, fontWeight: '700' },
  offer: { marginTop: 16, padding: 14, borderRadius: 16 },
  stopChoice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  stopPopup: { width: 240, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16 },
  planHeading: { fontSize: 11, fontWeight: '600', letterSpacing: 1.5 },
  destPin: { alignItems: 'center' },
  destPinHead: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#111827', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ffffff' },
  destPinTail: { width: 2, height: 8, backgroundColor: '#111827' },
  startPinHead: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#111827' },
  startPinDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#111827' },
  proximityAlert: { marginTop: 14, padding: 12, borderRadius: 14, alignItems: 'center' },
  proximityText: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
})