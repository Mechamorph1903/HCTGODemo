import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, Animated, RefreshControl } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import MapboxGL from '@rnmapbox/maps'
import { minutesToClockString, getNextArrivalStatus, routeDayEnd, stopScheduleOn, runsOf, nextRunDay, todayIndex, DAY_NAMES, daysInWords, runsOnDay } from '@/utils/schedule'
import { useLiveBuses } from '@/context/BusPositionsContext'
import { useTransitData } from '@/context/TransitDataContext'
import { useAuthContext } from '@/context/AuthContext'
import { buildLineCoords, resolveBusRoute, transferRoutesOf } from '@/utils/navigation'
import { poleMates } from '@/utils/stopRoutes'
import { POLE_FEATURES, featuresAt } from '@/constants/poleFeatures'
import { useTheme } from '@/hooks/use-theme'
import { useStatus } from '@/hooks/use-status'
import { routeLabel } from '@/utils/routeNames'
import { useMapStyleURL } from '@/hooks/useMapStyle'
import MapControls, { MAP_ORNAMENTS } from '@/components/MapControls'
import { TRANSFER_STOP_IMAGES, transferStopStyle, notTransfer, isTransfer } from '@/constants/transferStop'
import LiveBusNotice from '@/components/LiveBusNotice'

export default function RoutePage() {
  const { route } = useLocalSearchParams<{ route: string }>()
  const router = useRouter()
  const theme = useTheme()
  const status = useStatus()
  const mapStyleURL = useMapStyleURL()
  const insets = useSafeAreaInsets()
  const cameraRef = useRef<MapboxGL.Camera>(null)

  const [expandedStop, setExpandedStop] = useState<string | null>(null)
  const [selectedStop, setSelectedStop] = useState<any>(null)
  const [selectedStopCoords, setSelectedStopCoords] = useState<[number, number] | null>(null)
  const busPositions = useLiveBuses()
  const { routes: allRoutes, allStops, busDocs, poles, loading: transitLoading, refresh } = useTransitData()
  const { profile, toggleFavorite } = useAuthContext()

  const [refreshing, setRefreshing] = useState(false)
  //the key to the dots and icons on each stop, folded away until asked for
  const [legendOpen, setLegendOpen] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }

  //this screen used to open its own listeners on the route document and on every stop with
  //this routeId. those documents are already arriving live through TransitDataContext, so the
  //listeners were a second copy of the same data - and a listener that attaches, detaches and
  //attaches again is billed the whole collection each time, which on a route of fifty stops is
  //fifty reads for every visit to the page. reading from the context costs nothing
  const routeId = route!.toLowerCase()
  const currRoute = useMemo(
    () => allRoutes.find((r: any) => r.id === routeId) ?? null,
    [allRoutes, routeId]
  )
  const routeStops = useMemo(
    () => allStops
      .filter((stop: any) => stop.routeId === routeId)
      .sort((a: any, b: any) => a.stopNum - b.stopNum),
    [allStops, routeId]
  )

  //only a genuinely empty cache is "loading" - once routes have arrived, a missing route is
  //a missing route, not a slow one
  const loading = transitLoading && !currRoute


  //fit camera to route bounds (stops only — buses excluded so they don't throw off the zoom)
  const stopBounds = routeStops.length ? {
    ne: [Math.max(...routeStops.map(s => s.coords[1])), Math.max(...routeStops.map(s => s.coords[0]))] as [number, number],
    sw: [Math.min(...routeStops.map(s => s.coords[1])), Math.min(...routeStops.map(s => s.coords[0]))] as [number, number],
  } : null

  //frames the route's stops — used on load and by the reset control
  const fitToStops = () => {
    if (!stopBounds || !cameraRef.current) return
    cameraRef.current.fitBounds(stopBounds.ne, stopBounds.sw, 40, 300)
  }

  useEffect(() => { fitToStops() }, [routeStops])

  //precompute route line coords
  const lineCoords = currRoute && routeStops.length
    ? buildLineCoords(currRoute, routeStops)
    : []

  //filter bus positions for this route
  const routeBusGeoJSON = currRoute && busPositions.length ? {
    type: 'FeatureCollection' as const,
    features: busPositions
      .filter((bus: any) => resolveBusRoute(bus.attributes.created_user, busDocs, allRoutes)?.id === currRoute.id)
      .map((bus: any) => ({
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'Point' as const, coordinates: [bus.geometry.x, bus.geometry.y] }
      }))
  } : null

  //which day's times to show. today, or on a day this route does not run, the next day it does -
  //a weekday route shows monday's times on a saturday rather than an empty list. the days a route
  //runs come from its runs (set in the admin), not from a fixed weekend
  const today = todayIndex()
  const runsToday = currRoute ? runsOf(currRoute, today).length > 0 : true
  const shownDay = currRoute ? (runsToday ? today : nextRunDay(currRoute, today)) : today
  const shownRuns = currRoute && shownDay != null ? runsOf(currRoute, shownDay) : []
  //the days it actually has buses, worked out from its days and runs together, so what riders
  //read is always what the timetable does
  const daysRunning = currRoute ? [0, 1, 2, 3, 4, 5, 6].filter(d => runsOnDay(currRoute, d)) : []

  if (loading || !currRoute) {
    return (
      <View style={[styles.loadingWrap, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color="#3B82F6" style={{ marginTop: 40 }} />
      </View>
    )
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { backgroundColor: theme.background, borderBottomColor: theme.border, paddingTop: insets.top + 8 }]}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} accessibilityLabel="Go back">
          <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} tintColor={theme.textSecondary} size={22} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
          {routeLabel(currRoute)} {currRoute.alt}
        </Text>
      </View>
      {/* above the map, where the missing buses would be */}
      <LiveBusNotice style={{ marginTop: 8 }} />

      <ScrollView 
        style={styles.scroll} 
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.text}
            colors={['#3B82F6']} 
          />
        }
      >

        {/* Suspended: no buses at all, set from admin. Said before anything else on the page,
            because every timetable below it is the timetable for a bus that is not coming */}
        {currRoute.outOfService && (
          <View style={[styles.statusBanner, { backgroundColor: status.dangerBg, borderColor: status.dangerBorder }]}>
            <View style={styles.statusTop}>
              <View style={[styles.liveDot, { backgroundColor: status.dangerText }]} />
              <Text style={[styles.statusLabel, { color: status.dangerText }]}>NO SERVICE</Text>
            </View>
            <Text style={[styles.statusBody, { color: theme.text }]}>
              No buses are running on this route right now. The times below are its normal
              timetable, for when service returns.
            </Text>
          </View>
        )}

        {/* Route status banner. flat like the rest of the page - one tinted block, no emoji, no
            nested pastel boxes. the urgency comes from the pulsing dot and the size of the number,
            not from colour everywhere: the first thing read is how late, then why */}
        {currRoute.routeStatus?.status === "Active" && !currRoute.outOfService && (
          <View style={[styles.statusBanner, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}>
            <View style={styles.statusTop}>
              <LiveDot color={status.warningText} />
              <Text style={[styles.statusLabel, { color: status.warningText }]}>
                {currRoute.routeStatus.type === "Delay" ? "DELAYED" : (currRoute.routeStatus.type || "NOTICE").toUpperCase()}
              </Text>
              {currRoute.routeStatus.type === "Delay" && Number(currRoute.routeStatus.time) > 0 && (
                <Text style={[styles.statusMinutes, { color: status.warningText }]}>
                  +{currRoute.routeStatus.time}<Text style={styles.statusUnit}> min</Text>
                </Text>
              )}
            </View>
            <Text style={[styles.statusBody, { color: theme.text }]}>
              {currRoute.routeStatus.type === "Delay"
                ? "Buses are running late. The stop times below include the delay."
                : "This route is running on a modified pattern."
              }
            </Text>
            {!!currRoute.routeStatus.details && (
              <Text style={[styles.statusNote, { color: theme.textSecondary, borderTopColor: status.warningBorder }]}>
                <Text style={{ fontWeight: '700' }}>Dispatch  </Text>{currRoute.routeStatus.details}
              </Text>
            )}
          </View>
        )}

        {/* Route info card */}
        <View style={[styles.infoCard, { borderLeftColor: currRoute.color }]}>
          <Text style={[styles.routeTitle, { color: theme.text }]}>{currRoute.info}</Text>
          <Text style={{ color: theme.textSecondary }}>Runs: {daysInWords(daysRunning)}</Text>
          <Text style={{ color: theme.textSecondary }}>Run Time: {minutesToClockString(shownRuns[0]?.start ?? currRoute.runtime.start)} to {minutesToClockString(shownDay != null ? routeDayEnd(currRoute, shownDay) : currRoute.runtime.end)}{shownDay != null && shownDay !== today ? ` (${DAY_NAMES[shownDay]})` : ''}</Text>
          <Text style={{ color: theme.textSecondary }}>
            Frequency: {currRoute.frequency.length === 2
              ? `${currRoute.frequency[1]} minutes (2 Buses) - ${currRoute.frequency[0]} minutes (1 Bus)`
              : `${currRoute.frequency[0]} minutes`}
          </Text>
        </View>

        {/* Map */}
        <View style={styles.mapWrap}>
          <MapboxGL.MapView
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
              defaultSettings={stopBounds ? {
                bounds: { ne: stopBounds.ne, sw: stopBounds.sw, paddingTop: 40, paddingBottom: 40, paddingLeft: 40, paddingRight: 40 },
              } : {
                centerCoordinate: [-89.2903, 31.3271],
                zoomLevel: 13,
              }}
              animationDuration={300}
            />

            <MapboxGL.UserLocation />

            {/* Route line */}
            {lineCoords.length > 1 && (
              <MapboxGL.ShapeSource
                id={`route-${currRoute.id}`}
                shape={{ type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords }, properties: {} }}
              >
                <MapboxGL.LineLayer id={`route-line-${currRoute.id}`} style={{ lineColor: currRoute.color, lineWidth: 4 }} />
              </MapboxGL.ShapeSource>
            )}

            {/* Stop markers */}
            {routeStops.length > 0 && (() => {
              const skippedSet = new Set(currRoute.skippedStops || [])
              return (
              <MapboxGL.ShapeSource
                id={`stops-${currRoute.id}`}
                shape={{
                  type: 'FeatureCollection',
                  features: routeStops.map(stop => ({
                    type: 'Feature' as const,
                    properties: {
                      id: stop.id, name: stop.name, isSkipped: skippedSet.has(stop.id),
                      //a transfer set up on the dashboard to another route
                      isTransfer: transferRoutesOf(stop, allStops, allRoutes).length > 0,
                    },
                    geometry: { type: 'Point' as const, coordinates: [stop.coords[1], stop.coords[0]] }
                  }))
                }}
                onPress={(e: any) => {
                  const feature = e.features?.[0]
                  if (!feature) return
                  const stopId = feature.properties?.id
                  const stopName = feature.properties?.name
                  const isSkipped = feature.properties?.isSkipped
                  //every route's document at this pole, found by pole id rather than by name
                  const matching = poleMates(allStops.find((s: any) => s.id === stopId) ?? { id: stopId, name: stopName }, allStops)
                  const servedIds = [...new Set(matching.map((s: any) => s.routeId))]
                  const served = servedIds.map((id: string) => allRoutes.find((r: any) => r.id === id)).filter(Boolean)
                  const transferRoutes = [...new Map(matching
                    .flatMap((s: any) => transferRoutesOf(s, allStops, allRoutes))
                    .filter((r: any) => !servedIds.includes(r.id))
                    .map((r: any) => [r.id, r])).values()]
                  const coords = feature.geometry?.coordinates as [number, number]
                  setSelectedStop({ id: stopId, name: stopName, served, transferRoutes, isSkipped })
                  setSelectedStopCoords(coords)
                }}
                hitbox={{ width: 20, height: 20 }}
              >
                <MapboxGL.CircleLayer
                  id={`stops-stop-${currRoute.id}`}
                  filter={notTransfer}
                  style={{
                    circleRadius: 4,
                    circleColor: ['case', ['get', 'isSkipped'], '#94a3b8', '#ffffff'],
                    circleStrokeColor: ['case', ['get', 'isSkipped'], '#94a3b8', currRoute.color],
                    circleStrokeWidth: 2,
                    circleOpacity: ['case', ['get', 'isSkipped'], 0.5, 1],
                  }}
                />
                {/* transfer stops get the swap icon instead of a dot - see constants/transferStop */}
                <MapboxGL.SymbolLayer id={`stops-transfer-${currRoute.id}`} filter={isTransfer} style={transferStopStyle} />
              </MapboxGL.ShapeSource>
              )
            })()}

            {/* Live bus positions for THIS route */}
            {routeBusGeoJSON && routeBusGeoJSON.features.length > 0 && (
              <MapboxGL.ShapeSource id="route-bus-positions" shape={routeBusGeoJSON}>
                <MapboxGL.CircleLayer
                  id="route-bus-layer"
                  style={{
                    circleRadius: 8,
                    circleColor: currRoute.color, // Match the bus to the route page color!
                    circleStrokeColor: '#ffffff',
                    circleStrokeWidth: 2,
                  }}
                />
              </MapboxGL.ShapeSource>
            )}

            {/* Selected stop popup anchored to the map */}
              {selectedStop && selectedStopCoords && (
                <MapboxGL.MarkerView
                  key={`popup-${selectedStop.id}`}
                  id={`popup-${selectedStop.id}`}
                  coordinate={selectedStopCoords}
                  anchor={{ x: 0.5, y: 1.2 }} // Anchors it slightly above the stop dot
                >
                  <View style={[styles.stopPopup, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                    
                    {/* Title & Favorite Button Row */}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>{selectedStop.name}</Text>
                        {selectedStop.isSkipped && (
                          <Text style={{ fontSize: 11, color: '#ef4444', fontWeight: '500', marginTop: 2 }}>Skipped — detour in effect</Text>
                        )}
                      </View>
                      
                      {/* The New Favorite Button */}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => toggleFavorite(selectedStop.id)}
                        hitSlop={15}
                        accessibilityLabel={`${profile?.favoriteStops?.includes(selectedStop.id) ? 'Remove from' : 'Add to'} favourites, ${selectedStop.name}`}
                      >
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

                    {/* Which routes serve this pole */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                      {selectedStop.served.map((r: any) => (
                        <View key={`serve-${r.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, maxWidth: '100%' }}>
                          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: r.color }} />
                          <Text style={{ flexShrink: 1, fontSize: 11, color: theme.textSecondary }}>{r.name}</Text>
                        </View>
                      ))}
                    </View>

                    {/* The Colored Transfer List */}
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
            <MapControls cameraRef={cameraRef} onReset={fitToStops} />
        </View>

        {/* the key to the dots and icons under each stop. it took the place of the old "Route
            Transfers" row of coloured dots - transfers are the first thing it explains - and stays
            folded until asked for, so the list itself carries no words for them */}
        <View style={styles.transferRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setLegendOpen(v => !v)}
            accessibilityLabel="Legend"
            accessibilityState={{ expanded: legendOpen }}
            hitSlop={10}
            style={styles.legendToggle}
          >
            <Text style={{ color: theme.textSecondary, fontSize: 14 }}>Legend</Text>
            <SymbolView
              name={legendOpen ? { ios: 'minus', android: 'remove' } : { ios: 'plus', android: 'add' }}
              tintColor={theme.textSecondary}
              size={12}
            />
          </Pressable>
        </View>
        {legendOpen && (
          <View style={[styles.legendPanel, { backgroundColor: theme.backgroundElement }]}>
            <View style={styles.legendItem}>
              <View style={{ flexDirection: 'row', gap: 3, width: 18 }}>
                <View style={[styles.legendDot, { backgroundColor: '#1D4ED8' }]} />
                <View style={[styles.legendDot, { backgroundColor: '#16A34A' }]} />
              </View>
              <Text style={[styles.legendText, { color: theme.text }]}>Routes you can change to at this stop</Text>
            </View>
            {POLE_FEATURES.map(f => (
              <View key={f.key} style={styles.legendItem}>
                <View style={{ width: 18, alignItems: 'center' }}>
                  <SymbolView name={f.icon} tintColor={theme.textSecondary} size={14} />
                </View>
                <Text style={[styles.legendText, { color: theme.text }]}>{f.label}</Text>
              </View>
            ))}
            <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
              Icons show what HCT has confirmed is at a stop. No icon can also mean it has not been checked yet.
            </Text>
          </View>
        )}

        {/* Weekend banner */}
        {!runsToday && (
          <View style={styles.weekendBanner}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: '#92400E', textAlign: 'center' }}>This route does not run on {DAY_NAMES[today]}s</Text>
            <Text style={{ fontSize: 12, color: '#B45309', textAlign: 'center', marginTop: 4 }}>
              {shownDay != null ? `Times shown are for ${DAY_NAMES[shownDay]}.` : 'This route has no runs scheduled.'}
            </Text>
          </View>
        )}

        {/* Stop list */}
        <View style={[styles.stopListBorder, { borderLeftColor: theme.textMuted }]}>
          {routeStops.map((stop, index) => {
            const skippedSet = new Set(currRoute.skippedStops || [])
            const isSkipped = skippedSet.has(stop.id)
            //every time a bus reaches this stop on the shown day, from the route's runs
            const stopTimes = shownDay != null ? stopScheduleOn(currRoute, stop.minuteOffset, shownDay) : []
            const nextArrival = getNextArrivalStatus(stopTimes, routeDayEnd(currRoute))
            //the next bus is the day's last one here: once it goes there is no other, so it says so
            const lastBus = runsToday && stopTimes.length > 0 && nextArrival === stopTimes[stopTimes.length - 1]

            return (
              <View key={index} style={[styles.stopCard, { borderColor: isSkipped ? theme.textMuted : theme.border }, isSkipped && { opacity: 0.5 }]}>
                <View style={styles.stopMain}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontWeight: 800 }}>{stop.name}</Text>
                    {isSkipped && <Text style={{ fontSize: 11, color: '#ef4444', fontWeight: '500', marginTop: 2 }}>Skipped — detour in effect</Text>}
                    {/* transfer dots, then a little gap, then what is at the stop - one line, so a
                        stop with neither takes no extra room */}
                    {(() => {
                      const transfers = transferRoutesOf(stop, allStops, allRoutes)
                      const features = featuresAt(stop, poles)
                      if (!transfers.length && !features.length) return null
                      return (
                        <View
                          style={styles.transferDots}
                          accessible
                          accessibilityLabel={[
                            transfers.length ? `Transfer to ${transfers.map((r: any) => r.name).join(', ')}` : '',
                            features.length ? `Has ${features.map(f => f.label.toLowerCase()).join(', ')}` : '',
                          ].filter(Boolean).join('. ')}
                        >
                          {transfers.map((r: any) => (
                            <View key={r.id} style={[styles.legendDot, { backgroundColor: r.color }]} />
                          ))}
                          {transfers.length > 0 && features.length > 0 && <View style={{ width: 6 }} />}
                          {features.map(f => (
                            <SymbolView key={f.key} name={f.icon} tintColor={theme.textMuted} size={13} />
                          ))}
                        </View>
                      )
                    })()}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 11, color: lastBus ? '#D97706' : theme.textMuted, fontWeight: lastBus ? '700' : '400' }}>{lastBus ? 'Last bus' : 'Next Scheduled'}</Text>
                    <Text style={{ fontSize: 14, fontWeight: '500', color: theme.text }}>{runsToday ? nextArrival : 'No service'}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setExpandedStop(expandedStop === stop.id ? null : stop.id)}
                    accessibilityLabel={`Daily schedule for ${stop.name}`}
                    accessibilityState={{ expanded: expandedStop === stop.id }}
                    style={[styles.expandBtn, { borderColor: theme.border }]}
                  >
                    <SymbolView
                      name={expandedStop === stop.id
                        ? { ios: 'minus', android: 'remove' }
                        : { ios: 'plus', android: 'add' }
                      }
                      tintColor={theme.text}
                      size={12}
                    />
                  </Pressable>
                </View>

                {expandedStop === stop.id && (
                  <View style={[styles.scheduleWrap, { backgroundColor: theme.backgroundElement }]}>
                    <Text style={[styles.scheduleLabel, { color: theme.textSecondary }]}>{shownDay != null && shownDay !== today ? `${DAY_NAMES[shownDay]}'s Schedule:` : 'Full Daily Schedule:'}</Text>
                    <View style={styles.timeGrid}>
                      {stopTimes.map((time: string, ti: number) => (
                        <View key={ti} style={[styles.timePill, { backgroundColor: theme.background, borderColor: ti === stopTimes.length - 1 ? '#D97706' : theme.border }]}>
                          <Text style={{ fontSize: 13, color: theme.textSecondary }}>{time}{ti === stopTimes.length - 1 ? ' · Last' : ''}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            )
          })}
        </View>
      </ScrollView>
    </View>
   
  )
}

//a slow fade in and out, to say "this is happening now" without moving anything on the page.
//opacity only, on the native driver, so it costs nothing on the js thread
function LiveDot({ color }: { color: string }) {
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.25, duration: 800, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [opacity])
  return <Animated.View style={[styles.liveDot, { backgroundColor: color, opacity }]} />
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  loadingWrap: { flex: 1, padding: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingVertical: 12, borderBottomWidth: 1 },
  headerTitle: { fontWeight: 'bold', fontSize: 18, letterSpacing: -0.3, flex: 1 },
  colorDot: { width: 12, height: 12, borderRadius: 6 },
  statusBanner: { marginHorizontal: 24, marginTop: 16, paddingHorizontal: 16, paddingVertical: 14, borderWidth: 1, borderRadius: 12 },
  statusTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 1.2 },
  statusMinutes: { marginLeft: 'auto', fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  statusUnit: { fontSize: 13, fontWeight: '600', letterSpacing: 0 },
  statusBody: { fontSize: 14, marginTop: 6, lineHeight: 20 },
  statusNote: { fontSize: 13, marginTop: 10, paddingTop: 10, borderTopWidth: 1, lineHeight: 18 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  infoCard: { paddingLeft: 20, borderLeftWidth: 4, marginHorizontal: 24, marginTop: 16, marginBottom: 20 },
  routeTitle: { fontSize: 17, marginBottom: 10 },
  mapWrap: { height: 420, borderRadius: 12, overflow: 'hidden', marginHorizontal: 24 },
  map: { flex: 1 },
  transferRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24, marginVertical: 16 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  stopListBorder: { borderLeftWidth: 2, paddingLeft: 16, marginHorizontal: 24 },
  stopCard: { borderBottomWidth: 1, borderRadius: 8, padding: 12, marginBottom: 12 },
  stopMain: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  transferDots: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  legendToggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendPanel: { marginHorizontal: 24, marginTop: -6, marginBottom: 16, padding: 14, borderRadius: 14, gap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendText: { fontSize: 13 },
  expandBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  scheduleWrap: { marginTop: 12, padding: 12, borderRadius: 8 },
  scheduleLabel: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timePill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, borderWidth: 1 },
  weekendBanner: { marginHorizontal: 24, marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' },
  stopPopupBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-start', alignItems: 'center', paddingTop: 12 },
  //a set width rather than min and max. a map marker is laid out with no width of its own to fit
  //into, so with only a maximum the route row could size itself wider than the box and spill out.
  //fixed, the name and the routes both wrap inside it
  stopPopup: { width: 260, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1 },
})