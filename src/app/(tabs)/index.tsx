import { useCallback, useEffect, useRef, useState, useMemo } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, Dimensions, RefreshControl, ActivityIndicator} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import MapboxGL from '@rnmapbox/maps'
import { db } from '@/data/firebase'
import { collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useLiveBuses } from '@/context/BusPositionsContext'
import { useTransitData } from '@/context/TransitDataContext'
import { useAuthContext } from '@/context/AuthContext'
import { findNearestStops, buildLineCoords, resolveBusRoute, transferRoutesOf, estimateBusETA, distanceMeters } from '@/utils/navigation'
import { poleMates } from '@/utils/stopRoutes'
import { featuresAt } from '@/constants/poleFeatures'
import { routeDayEnd, upcomingPasses, minutesToClockString, runsOf } from '@/utils/schedule'
import { readableTextColor } from '@/utils/contrast'
import { useTheme } from '@/hooks/use-theme'
import HelpButton from '@/components/HelpButton'
import { useStatus } from '@/hooks/use-status'
import { useMapStyleURL } from '@/hooks/useMapStyle'
import MapControls, { MAP_ORNAMENTS } from '@/components/MapControls'
import { TRANSFER_STOP_IMAGES, transferStopStyle, notTransfer, isTransfer } from '@/constants/transferStop'
import StaleDataNotice from '@/components/StaleDataNotice'
import LiveBusNotice from '@/components/LiveBusNotice'
import MapLegend from '@/components/MapLegend'
import { useThemeContext } from '@/context/ThemeContext'
import { stopLabelStyle, HOME_LABEL_MIN_ZOOM } from '@/constants/stopLabels'
import DataUpdatedNotice from '@/components/DataUpdatedNotice'
import { useServiceStatus } from '@/context/ServiceStatusContext'

export default function Home() {
  const theme = useTheme()
  //the stop names' colours follow the map, which follows the app's light or dark setting
  const { isDark } = useThemeContext()
  const status = useStatus()
  const mapStyleURL = useMapStyleURL()
  const router = useRouter()
  //a stop picked in the stop search, handed over when the search sheet closes (see search.tsx)
  const { focusStop } = useLocalSearchParams<{ focusStop?: string }>()
  const insets = useSafeAreaInsets()
  const mapRef = useRef<MapboxGL.MapView>(null)
  const cameraRef = useRef<MapboxGL.Camera>(null)
  const scrollRef = useRef<ScrollView>(null)
  const mapHeight = Math.round(Dimensions.get('window').height * 0.62)

  const { routes: rawRoutes, allStops, busDocs, poles, refresh} = useTransitData()
  const [refreshing, setRefreshing] = useState(false)
  const [isManualRefreshing, setIsManualRefreshing] = useState(false)


  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await refresh()
    } finally {
      setRefreshing(false)
    }
  }, [refresh])
  const routes = rawRoutes.filter((r: any) => r.isActive !== false).sort((a: any, b: any) => (b.isSpecial ? 1 : 0) - (a.isSpecial ? 1 : 0))
  const [activeFilter, setActiveFilter] = useState<string | null>(null)
  const [hasNewAlerts, setHasNewAlerts] = useState(false)
  const [selectedStop, setSelectedStop] = useState<any>(null)
  const [selectedStopCoords, setSelectedStopCoords] = useState<[number, number] | null>(null)
  const busPositions = useLiveBuses()
  const { profile, toggleFavorite } = useAuthContext()

  //where the rider is, for picking the stop on each favourite route that is nearest to them.
  //the map's own location layer reports it, so no extra permission prompt. updates under 50m are
  //ignored (same state back, so no re-render) or every gps jitter would redraw the favourites
  const [userCoords, setUserCoords] = useState<[number, number] | null>(null)
  const handleUserUpdate = useCallback((loc: any) => {
    const lat = loc?.coords?.latitude
    const lng = loc?.coords?.longitude
    if (typeof lat !== 'number' || typeof lng !== 'number') return
    setUserCoords(prev => (prev && distanceMeters(prev[0], prev[1], lat, lng) < 50 ? prev : [lat, lng]))
  }, [])

  //a countdown that does not tick is a lie: re-read the clock twice a minute
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])

  const greetings = ['Welcome', 'Hey', "What's good", 'Howdy', 'Yo', 'Sup']
  const [greeting] = useState(() => greetings[Math.floor(Math.random() * greetings.length)])

  const getBusColor = (createdUser: string) => {
    const resolved = resolveBusRoute(createdUser, busDocs, routes)
    return resolved ? resolved.color : 'Gray'
  }

  useEffect(() => {
    //fetches a handful rather than just the newest, because the newest may have expired and
    //expired alerts are hidden in the list. taking only one meant the unread dot could point at
    //a notice the rider then could not find anywhere
    const alertsQuery = query(collection(db, "alerts"), orderBy("createdAt", "desc"), limit(10))
    const unsubscribe = onSnapshot(alertsQuery, async (snapshot) => {
      if (snapshot.empty) { setHasNewAlerts(false); return }

      const now = Date.now()
      const newestLive = snapshot.docs
        .map((d) => d.data())
        .find((a: any) => {
          const expiry = a.expiresAt?.toMillis?.()
          return !expiry || expiry > now
        })

      if (!newestLive) { setHasNewAlerts(false); return }

      const latestMs = newestLive.createdAt?.toMillis?.() ?? 0
      const lastSeen = await AsyncStorage.getItem('lastSeenAlertsAt')
      setHasNewAlerts(latestMs > Number(lastSeen || 0))
    })
    return () => unsubscribe()
  }, [])

  const openAlerts = async () => {
    await AsyncStorage.setItem('lastSeenAlertsAt', String(Date.now()))
    setHasNewAlerts(false)
    router.push('/alerts' as any)
  }

  //frames the map on every stop in the system — used on first load and by the reset control
  const fitToStops = useCallback(() => {
    if (!allStops.length || !cameraRef.current) return
    const lats = allStops.map(s => s.coords[0])
    const lngs = allStops.map(s => s.coords[1])
    cameraRef.current.fitBounds(
      [Math.max(...lngs), Math.max(...lats)],
      [Math.min(...lngs), Math.min(...lats)],
      40
    )
  }, [allStops])

  //opens the popup for a stop. the map tap and the stop search both come through here, so the
  //popup is worked out the same way whichever one the rider used
  const selectStop = (stop: any) => {
    //a pole on two routes is two stop documents sharing a pole id: gather every route at it
    const matching = poleMates(stop, allStops)
    const servedIds = [...new Set(matching.map((s: any) => s.routeId))]
    const served = servedIds.map(id => routes.find(r => r.id === id)).filter(Boolean)
    const transferRoutes = [...new Map(matching
      .flatMap((s: any) => transferRoutesOf(s, allStops, routes))
      .filter((r: any) => !servedIds.includes(r.id))
      .map((r: any) => [r.id, r])).values()]
    const isSkipped = !!routes.find((r: any) => r.id === stop.routeId)?.skippedStops?.includes(stop.id)

    //what the pole has (a bench, a shelter) and how to spot it, from its details in the admin. the
    //staff notes on a pole are left out - they are written for staff, not riders
    const pole = stop.poleId ? poles.find((p: any) => p.id === stop.poleId) : null
    const features = featuresAt(stop, poles)
    const landmark = typeof pole?.landmark === 'string' ? pole.landmark.trim() : ''

    setSelectedStop({ id: stop.id, name: stop.name, served, transferRoutes, isSkipped, features, landmark })
    //the map wants [lng, lat], stops are stored [lat, lng]
    setSelectedStopCoords([stop.coords[1], stop.coords[0]])
  }

  //a stop picked in search: scroll up to the map, fly to the stop and open its popup
  useEffect(() => {
    //waits for the stops to load. allStops is a dependency, so this runs again once they arrive
    if (!focusStop || !allStops.length) return
    const stop = allStops.find(s => s.id === focusStop)
    if (!stop) return

    //a route filter left on from earlier could be hiding this stop
    setActiveFilter(null)
    selectStop(stop)

    //YOUR TURN (ref 1): the search button sits under the map, so the rider has usually scrolled
    //down. scroll the page back to the top here so the map is on screen. you will need to make
    //a ref for the ScrollView and attach it - look for the other YOUR TURN further down
    scrollRef.current?.scrollTo({y: 0, animated: true})
    

    //YOUR TURN (ref 2): move the map camera to the stop. cameraRef already exists and is attached
    //to the map (see fitToStops above for how it is used). the stop's position for the camera is
    //[stop.coords[1], stop.coords[0]], and a zoomLevel around 16 is close enough to see the street
    cameraRef.current?.setCamera({centerCoordinate: [stop.coords[1], stop.coords[0]], zoomLevel: 16, animationDuration: 800})

    //cleared so picking the same stop a second time still counts as a change and runs this again
    router.setParams({ focusStop: undefined })
  }, [focusStop, allStops])

  //fit camera to stop bounds once data loads
  useEffect(() => { fitToStops() }, [fitToStops])

  //EFFECT 2: live bus positions via hook
  // (useLiveBuses already handles the polling)

  //precompute route GeoJSON for declarative map rendering
  const routeGeoData = useMemo(() => {
    return routes.map(route => {
      const routeStops = allStops
        .filter(s => s.routeId === route.id)
        .sort((a, b) => a.stopNum - b.stopNum)
      const lineCoords = buildLineCoords(route, routeStops)
      return { route, routeStops, lineCoords }
    })
  }, [routes, allStops])

  //precompute bus GeoJSON — re-derived when positions or filter changes
  const busGeoJSON = useMemo(() => {
    if (!busPositions.length) return null
    const resolvedBuses = busPositions.filter((bus: any) => resolveBusRoute(bus.attributes.created_user, busDocs, routes))
    const filteredBuses = activeFilter
      ? resolvedBuses.filter((bus: any) => resolveBusRoute(bus.attributes.created_user, busDocs, routes)?.name === activeFilter)
      : resolvedBuses
    return {
      type: 'FeatureCollection' as const,
      features: filteredBuses.map((bus: any) => ({
        type: 'Feature' as const,
        properties: { color: getBusColor(bus.attributes.created_user) },
        geometry: { type: 'Point' as const, coordinates: [bus.geometry.x, bus.geometry.y] }
      }))
    }
  }, [busPositions, activeFilter, routes, busDocs])

  //what each favourite card shows: when the next bus reaches the stop nearest the rider, and
  //whether the route is running at all. every favourite is listed whether or not a bus is out, so
  //outside service hours the section does not vanish and a rider can tell their favourites are saved
  //
  //it used to describe where the buses were ("near X, next Y"). that is the map's job, and it
  //answers a question nobody has - the one a rider has is "when does mine get to me"
  //while dispatch has halted the service there is no next bus to count down to
  const { halted: serviceHalted } = useServiceStatus()

  const favoriteStopsData = useMemo(() => {
    if (!profile?.favoriteStops?.length || !allStops.length) return []

    const minutes = clock.getHours() * 60 + clock.getMinutes()
    //each route says which days it runs through its runs, so "no service today" is per route now
    const day = clock.getDay()
    
    // We now return an object so the UI can style the number and text differently!
    const countdown = (mins: number) => {
      if (mins <= 0) return { value: 'Now', label: '' }
      if (mins < 90) return { value: String(mins), label: 'mins away' }
      return { value: minutesToClockString(minutes + mins), label: '' }
    }

    return profile.favoriteStops.map((stopId: string) => {
      const baseStop = allStops.find((s: any) => s.id === stopId)
      if (!baseStop) return null
      
      //every route's document at the favourite's pole
      const allPoles = poleMates(baseStop, allStops)
      const servedRouteIds = [...new Set(allPoles.map((s: any) => s.routeId))]
      const servedRoutes = servedRouteIds.map(id => routes.find((r: any) => r.id === id)).filter(Boolean)

      const routeETAs = servedRoutes.map(route => {
        const pole = allPoles.find((s: any) => s.routeId === route.id)
        const todaysRuns = runsOf(route, day)
        const dayStart = todaysRuns[0]?.start ?? route.runtime?.start ?? 390
        const dayEnd = route.runtime || route.runs ? routeDayEnd(route, day) : 1110
        
        let liveEta = null
        let schedEta = null
        let etaObj = { value: '', label: '' }
        let lastBus = false

        if (route.outOfService || serviceHalted) {
          etaObj = { value: 'No service', label: '' }
        } else if (!todaysRuns.length) {
          etaObj = { value: 'No service today', label: '' }
        } else if (minutes < dayStart) {
          etaObj = { value: 'Starts ' + minutesToClockString(dayStart), label: '' }
        } else if (minutes > dayEnd) {
          etaObj = { value: 'Ended for the day', label: '' }
        } else {
          const routeBuses = busPositions.filter((bus: any) => resolveBusRoute(bus.attributes.created_user, busDocs, routes)?.id === route.id)
          const routeStops = allStops.filter(s => s.routeId === route.id).sort((a, b) => a.stopNum - b.stopNum)
          
          const liveEtas = routeBuses.map((bus: any) => estimateBusETA(bus, pole, route, routeStops)).filter((n: any) => n != null)
          if (liveEtas.length) liveEta = Math.min(...(liveEtas as number[]))
          
          const times = upcomingPasses(route, pole, minutes, 2)
          if (times.length) schedEta = times[0] - minutes
          //only one more pass here today: the next bus is the last one, and the card says so
          lastBus = times.length === 1

          if (liveEta != null) {
            etaObj = countdown(liveEta)
          } else if (schedEta != null) {
            etaObj = countdown(schedEta)
          } else {
            etaObj = { value: 'Done for the day', label: '' }
          }
        }

        return { route, etaObj, lastBus }
      })

      return { stopId, stopName: baseStop.name, routeETAs, features: featuresAt(baseStop, poles) }
    }).filter(Boolean)
  }, [profile?.favoriteStops, busPositions, allStops, routes, clock, serviceHalted, poles])

  const handleManualRefresh = async () => {
    setIsManualRefreshing(true)
    try {
      await refresh() // Call your context's refresh function
    } finally {
      setIsManualRefreshing(false)
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* 1. FIXED HEADER */}
      {/* the same header as every other tab: title on the left, everything you can tap on the right */}
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        {/* a greeting with a long name shrinks a little to stay on one line, rather than pushing
            the icons off the edge */}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={[styles.headerTitle, { color: theme.text }]}
        >
          {profile?.firstName ? `${greeting}, ${profile.firstName}` : 'HCTGo'}
        </Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {/* two different things on purpose: the book opens the tutorial on how the app works, the
              circled i opens /info - fares, accessibility and how to reach HCT */}
          <HelpButton topic="home" size={22} />
          <Pressable accessibilityRole="button" onPress={() => router.push('/info' as any)} hitSlop={10} accessibilityLabel="Rider information: fares and contact">
            <SymbolView name={{ ios: 'info.circle', android: 'info' }} tintColor={theme.textSecondary} size={22} />
          </Pressable>
          {/* Header Manual Refresh Icon */}
          <Pressable accessibilityRole="button" onPress={handleManualRefresh} hitSlop={10} disabled={isManualRefreshing} accessibilityLabel="Refresh" accessibilityState={{ busy: isManualRefreshing, disabled: isManualRefreshing }}>
            {isManualRefreshing ? (
              <ActivityIndicator color={theme.text} size="small" />
            ) : (
              <SymbolView name={{ ios: 'arrow.clockwise', android: 'refresh' }} tintColor={theme.textSecondary} size={20} />
            )}
          </Pressable>

          {/* Notifications Bell */}
          <Pressable accessibilityRole="button" onPress={openAlerts} style={styles.bellWrap} hitSlop={10} accessibilityLabel={hasNewAlerts ? 'Alerts, new alerts waiting' : 'Alerts'}>
            <SymbolView name={{ ios: 'bell.fill', android: 'notifications' }} tintColor={theme.textSecondary} size={22} />
            {hasNewAlerts && <View style={styles.notifDot} />}
          </Pressable>
        </View>
      </View>

      {/* Cached Data Notice */}
      <StaleDataNotice />
      <DataUpdatedNotice />
      <LiveBusNotice />

      {/* 2. SCROLL CONTAINER (Hosts pull-to-refresh & filter pills) */}
      <ScrollView
        style={styles.scroll}
        ref={scrollRef}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.text}
            colors={['#3B82F6']}
            progressBackgroundColor={theme.backgroundElement}
          />
        }
      >
        {/* Route Filter Pills (Now scrolling with content) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          style={styles.filterStrip}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveFilter(null)}
            accessibilityState={{ selected: activeFilter === null }}
            style={[
              styles.pill,
              activeFilter === null
                ? { backgroundColor: theme.text }
                : { backgroundColor: theme.backgroundElement }
            ]}
          >
            <Text style={[styles.pillText, { color: activeFilter === null ? theme.background : theme.textSecondary }]}>
              All Routes
            </Text>
          </Pressable>
          {routes.map(route => (
            <Pressable
              accessibilityRole="button"
              key={route.name}
              onPress={() => setActiveFilter(route.name)}
              accessibilityLabel={route.name}
              accessibilityState={{ selected: activeFilter === route.name }}
              style={[
                styles.pill,
                activeFilter === route.name
                  ? { backgroundColor: route.color }
                  : { backgroundColor: theme.backgroundElement }
              ]}
            >
              <View style={[styles.dot, { backgroundColor: activeFilter === route.name ? readableTextColor(route.color, '#fff') : route.color }]} />
              <Text style={[styles.pillText, { color: activeFilter === route.name ? readableTextColor(route.color, '#fff') : theme.textSecondary }]}>
                {route.isSpecial ? '⚡ ' : ''}{route.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Map */}
        <View style={[styles.mapWrap, { height: mapHeight }]}>
          <MapboxGL.MapView
            ref={mapRef}
            style={styles.map}
            styleURL={mapStyleURL}
            {...MAP_ORNAMENTS}
            onPress={() => {
              if (selectedStop) {
                setSelectedStop(null)
                setSelectedStopCoords(null)
              }
            }}
          >
            <MapboxGL.Images images={TRANSFER_STOP_IMAGES} />
            <MapboxGL.Camera
              ref={cameraRef}
              defaultSettings={{ centerCoordinate: [-89.2903, 31.3271], zoomLevel: 12 }}
            />
            <MapboxGL.UserLocation onUpdate={handleUserUpdate} />

            {/* Route lines */}
            {routeGeoData.map(({ route, lineCoords }) => {
              const visible = activeFilter === null || route.name === activeFilter
              return (
                <MapboxGL.ShapeSource
                  key={`route-${route.id}`}
                  id={`route-${route.id}`}
                  shape={{ type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords }, properties: {} }}
                >
                  <MapboxGL.LineLayer
                    id={`route-line-${route.id}`}
                    style={{ lineColor: route.color, lineWidth: 4, visibility: visible ? 'visible' : 'none' }}
                  />
                </MapboxGL.ShapeSource>
              )
            })}

            {/* Stop markers */}
            {routeGeoData.map(({ route, routeStops }) => {
              const visible = activeFilter === null || route.name === activeFilter
              const skippedSet = new Set(route.skippedStops || [])
              return (
                <MapboxGL.ShapeSource
                  key={`stops-${route.id}`}
                  id={`stops-${route.id}`}
                  shape={{
                    type: 'FeatureCollection',
                    features: routeStops.map(stop => ({
                      type: 'Feature' as const,
                      properties: {
                        id: stop.id, name: stop.name, isSkipped: skippedSet.has(stop.id),
                        //a transfer set up on the dashboard to another running route
                        isTransfer: transferRoutesOf(stop, allStops, routes).length > 0,
                      },
                      geometry: { type: 'Point' as const, coordinates: [stop.coords[1], stop.coords[0]] }
                    }))
                  }}
                  onPress={(e: any) => {
                    //the tapped dot carries its stop id, so look the stop up and open it the same
                    //way the stop search does (see selectStop)
                    const stop = allStops.find(s => s.id === e.features?.[0]?.properties?.id)
                    if (stop) selectStop(stop)
                  }}
                  hitbox={{ width: 20, height: 20 }}
                >
                  <MapboxGL.CircleLayer
                    id={`stops-stop-${route.id}`}
                    filter={notTransfer}
                    style={{
                      circleRadius: 4,
                      circleColor: ['case', ['get', 'isSkipped'], '#94a3b8', '#ffffff'],
                      circleStrokeColor: ['case', ['get', 'isSkipped'], '#94a3b8', route.color],
                      circleStrokeWidth: 2,
                      circleOpacity: ['case', ['get', 'isSkipped'], 0.5, 1],
                      visibility: visible ? 'visible' : 'none'
                    }}
                  />
                  {/* transfer stops get the swap icon instead of a dot - see constants/transferStop */}
                  <MapboxGL.SymbolLayer
                    id={`stops-transfer-${route.id}`}
                    filter={isTransfer}
                    style={{ ...transferStopStyle, visibility: visible ? 'visible' : 'none' }}
                  />
                </MapboxGL.ShapeSource>
              )
            })}

            {/* stop names, once zoomed in to about street level (HOME_LABEL_MIN_ZOOM) - further out
                they would cover the lines. one name per pole, so a corner three routes share is not
                named three times over, and only for the routes the filter shows */}
            {(() => {
              const seen = new Set<string>()
              const features: any[] = []
              for (const { route, routeStops } of routeGeoData) {
                if (activeFilter !== null && route.name !== activeFilter) continue
                const skippedSet = new Set(route.skippedStops || [])
                for (const stop of routeStops) {
                  const key = stop.poleId || `${stop.name}|${stop.coords[0]}|${stop.coords[1]}`
                  if (seen.has(key)) continue
                  seen.add(key)
                  features.push({
                    type: 'Feature',
                    properties: {
                      name: stop.name, isSkipped: skippedSet.has(stop.id),
                      isTransfer: transferRoutesOf(stop, allStops, routes).length > 0,
                    },
                    geometry: { type: 'Point', coordinates: [stop.coords[1], stop.coords[0]] },
                  })
                }
              }
              return (
                <MapboxGL.ShapeSource id="stop-labels" shape={{ type: 'FeatureCollection', features }}>
                  <MapboxGL.SymbolLayer id="stop-labels-text" minZoomLevel={HOME_LABEL_MIN_ZOOM} style={stopLabelStyle(isDark)} />
                </MapboxGL.ShapeSource>
              )
            })()}

            {/* Live bus positions */}
            {busGeoJSON && busGeoJSON.features.length > 0 && (
              <MapboxGL.ShapeSource id="bus-positions" shape={busGeoJSON}>
                <MapboxGL.CircleLayer
                  id="bus-layer"
                  style={{
                    circleRadius: 8,
                    circleColor: ['get', 'color'],
                    circleStrokeColor: '#ffffff',
                    circleStrokeWidth: 2,
                  }}
                />
              </MapboxGL.ShapeSource>
            )}

            {/* Selected stop popup */}
            {selectedStop && selectedStopCoords && (
              <MapboxGL.MarkerView
                key={`popup-${selectedStop.id}`}
                id={`popup-${selectedStop.id}`}
                coordinate={selectedStopCoords}
                anchor={{ x: 0.5, y: 1.2 }}
              >
                <View style={[styles.stopPopup, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>{selectedStop.name}</Text>
                      {!!selectedStop.landmark && (
                        <Text style={{ fontSize: 11, color: theme.textSecondary, marginTop: 2 }}>{selectedStop.landmark}</Text>
                      )}
                      {selectedStop.isSkipped && (
                        <Text style={{ fontSize: 11, color: '#ef4444', fontWeight: '500', marginTop: 2 }}>Skipped — detour in effect</Text>
                      )}
                    </View>
                    <Pressable accessibilityRole="button" onPress={() => toggleFavorite(selectedStop.id)} hitSlop={15} accessibilityLabel={`${profile?.favoriteStops?.includes(selectedStop.id) ? 'Remove from' : 'Add to'} favourites, ${selectedStop.name}`}>
                      <SymbolView
                        name={profile?.favoriteStops?.includes(selectedStop.id)
                          ? { ios: 'star.fill', android: 'star' }
                          : { ios: 'star', android: 'star_border' }
                        }
                        tintColor={profile?.favoriteStops?.includes(selectedStop.id) ? '#FACC15' : theme.textMuted}
                        size={22}
                      />
                    </Pressable>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {selectedStop.served.map((r: any) => (
                      <View key={`serve-${r.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, maxWidth: '100%' }}>
                        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: r.color }} />
                        <Text style={{ flexShrink: 1, fontSize: 11, color: theme.textSecondary }}>{r.name}</Text>
                      </View>
                    ))}
                  </View>

                  {/* what is at the stop, icon and words, since the popup has the room the route
                      page's stop list does not */}
                  {selectedStop.features.length > 0 && (
                    <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: theme.border }}>
                      <Text style={{ fontSize: 11, color: theme.textMuted, marginBottom: 4 }}>At this stop:</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 4 }}>
                        {selectedStop.features.map((f: any) => (
                          <View key={`feat-${f.key}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' }}>
                            <SymbolView name={f.icon} tintColor={theme.textSecondary} size={12} />
                            <Text style={{ flexShrink: 1, fontSize: 11, color: theme.textSecondary }}>{f.label}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}

                  {selectedStop.transferRoutes.length > 0 && (
                    <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: theme.border }}>
                      <Text style={{ fontSize: 11, color: theme.textMuted, marginBottom: 4 }}>Walking Transfers:</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {selectedStop.transferRoutes.map((r: any) => (
                          <View key={`trans-${r.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, maxWidth: '100%' }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: r.color }} />
                            <Text style={{ flexShrink: 1, fontSize: 11, color: theme.textSecondary }}>{r.name}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              </MapboxGL.MarkerView>
            )}
          </MapboxGL.MapView>

          <MapControls mapRef={mapRef} cameraRef={cameraRef} onReset={fitToStops} />
        </View>

        {/* the key to the map: stops, transfer stops, skipped stops, buses and you, and what the
            dots and icons in a stop's popup mean. the same one the route page has */}
        <MapLegend inset={12} />

        {/* Favorite Stops Section */}
        <View style={styles.favSection}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={[styles.favTitle, { color: theme.text, marginBottom: 0 }]}>Favorite Stops</Text>
            <View
              style={{flexDirection: 'row', gap: 10}}
            >
              <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/search')}
              accessibilityLabel="Search stops"
              hitSlop={10}
              >
                <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} tintColor={theme.textMuted} size={22} />
              </Pressable>
            </View>
          </View>
          
          <View style={{ height: 1, backgroundColor: theme.border, marginBottom: 20 }} />

          {!profile?.favoriteStops?.length && (
            <Text style={[styles.favSub, { color: theme.textMuted }]}>Tap the star on any map stop to save it here.</Text>
          )}
          
          {favoriteStopsData.map(({ stopId, stopName, routeETAs, features }: any, index: number) => (
            <View key={`fav-stop-${stopId}`}>
              {/* the stop's name, then small icons for what is there - the same icons as the route
                  page, with the words read out for screen readers */}
              <View
                style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}
                accessible
                accessibilityLabel={features.length ? `${stopName}. Has ${features.map((f: any) => f.label.toLowerCase()).join(', ')}` : stopName}
              >
                <Text style={[styles.favName, { color: theme.text, fontSize: 18, marginBottom: 0 }]}>{stopName}</Text>
                {features.length > 0 && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    {features.map((f: any) => <SymbolView key={f.key} name={f.icon} tintColor={theme.textMuted} size={13} />)}
                  </View>
                )}
              </View>
              
              <View style={{ gap: 10 }}>
                {routeETAs.map(({ route, etaObj, lastBus }: any) => (
                  <Pressable
                    accessibilityRole="button"
                    key={`fav-route-${route.id}`}
                    onPress={() => router.push(`/route/${route.id}` as any)}
                    style={{ 
                      flexDirection: 'row', 
                      alignItems: 'center', 
                      borderLeftWidth: 4,
                      borderLeftColor: route.color, 
                      paddingLeft: 12,
                      paddingVertical: 4
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, fontWeight: '600', color: theme.text }}>
                        {route.name}
                      </Text>
                      {lastBus && <Text style={{ fontSize: 11, fontWeight: '700', color: '#D97706' }}>Last bus today</Text>}
                    </View>
                    
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                      <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>
                        {etaObj.value}
                      </Text>
                      {!!etaObj.label && (
                        <Text style={{ fontSize: 12, fontWeight: '600', color: theme.textMuted }}>
                          {etaObj.label}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                ))}
              </View>

              {index < favoriteStopsData.length - 1 && (
                <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 20 }} />
              )}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingBottom: 16 },
  headerTitle: { flexShrink: 1, fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  bellWrap: { position: 'relative' },
  notifDot: { position: 'absolute', top: -2, right: -2, width: 8, height: 8, borderRadius: 4, backgroundColor: '#3B82F6' },
  filterStrip: { maxHeight: 44, marginBottom: 4, marginTop: 2 },
  filterRow: { paddingHorizontal: 16, paddingVertical: 4, gap: 8, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, gap: 4 },
  pillText: { fontSize: 11, fontWeight: 'bold' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  scroll: { flex: 1 },
  mapWrap: { borderRadius: 12, overflow: 'hidden', marginTop: 8, marginHorizontal: 12 },
  map: { flex: 1 },
  favSection: { paddingHorizontal: 20, paddingVertical: 16 },
  favTitle: { fontWeight: 'bold', fontSize: 30, marginBottom: 8 },
  favCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 19, borderLeftWidth: 6 },
  favMain: { flex: 1 },
  favHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  favName: { fontWeight: '500', fontSize: 23 },
  favStop: { fontSize: 14, marginTop: 4, fontWeight: '600' },
  favStateRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  favLiveDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#22C55E' },
  favEta: { alignItems: 'flex-end', minWidth: 76 },
  favBig: { fontWeight: '800', letterSpacing: -0.5 },
  favCaption: { fontSize: 11, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' },
  favDelay: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  favDelayText: { fontSize: 10.5, fontWeight: '700', color: '#000000'  },
  favSub: { fontSize: 14, marginTop: 4, fontWeight: 'bold'},
  stopPopupBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-start', alignItems: 'center', paddingTop: 12 },
  //a set width rather than min and max. a map marker is laid out with no width of its own to fit
  //into, so with only a maximum the route row could size itself wider than the box and spill out.
  //fixed, the name and the routes both wrap inside it
  stopPopup: { width: 260, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1 },
  refreshFab: { position: 'absolute', bottom: 24, right: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: '#3B82F6', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4, elevation: 5, },
})


// elated im done