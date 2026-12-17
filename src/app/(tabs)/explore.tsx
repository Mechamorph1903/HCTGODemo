import { useEffect, useState, useMemo } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, FlatList, Platform, RefreshControl } from 'react-native'
import EventCalendar from '@/components/EventCalendar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import HelpButton from '@/components/HelpButton'
import { useExplorePlaces } from '@/hooks/useExplorePlaces'
import { useExploreEvents } from '@/hooks/useExploreEvents'
import { useTransitData } from '@/context/TransitDataContext'
import { servedStopsOf } from '@/utils/eventReach'

// 1. The Clean UI Lookup Table
// Keys must exactly match the group categories defined in your Cloud Function
const CATEGORY_UI: Record<string, { label: string, icon: any, color: string }> = {
  'food': { label: 'Food & Drink', icon: Platform.select({ ios: 'fork.knife', android: 'restaurant', default: 'restaurant' }), color: '#F59E0B' },
  'coffee': { label: 'Coffee', icon: Platform.select({ ios: 'cup.and.saucer.fill', android: 'local_cafe', default: 'local_cafe' }), color: '#B45309' },
  'entertainment': { label: 'Entertainment', icon: Platform.select({ ios: 'ticket.fill', android: 'local_activity', default: 'local_activity' }), color: '#F43F5E' },
  'attractions': { label: 'Attractions', icon: Platform.select({ ios: 'star.fill', android: 'local_play', default: 'local_play' }), color: '#D946EF' },
  'arts': { label: 'Arts & Culture', icon: Platform.select({ ios: 'paintpalette.fill', android: 'palette', default: 'palette' }), color: '#EC4899' },
  'outdoors': { label: 'Parks & Rec', icon: Platform.select({ ios: 'tree.fill', android: 'park', default: 'park' }), color: '#10B981' },
  'sports': { label: 'Sports & Gyms', icon: Platform.select({ ios: 'figure.run', android: 'fitness_center', default: 'fitness_center' }), color: '#f97316' },
  'shopping': { label: 'Shopping', icon: Platform.select({ ios: 'bag.fill', android: 'shopping_bag', default: 'shopping_bag' }), color: '#8B5CF6' },
  'study': { label: 'Books & Study', icon: Platform.select({ ios: 'book.fill', android: 'menu_book', default: 'menu_book' }), color: '#EF4444' },
  'campus': { label: 'University', icon: Platform.select({ ios: 'graduationcap.fill', android: 'school', default: 'school' }), color: '#3B82F6' },
  'worship': { label: 'Places of Worship', icon: Platform.select({ ios: 'building.columns.fill', android: 'church', default: 'account_balance' }), color: '#6366F1' },
  'banks': { label: 'Banks & ATMs', icon: Platform.select({ ios: 'dollarsign.circle.fill', android: 'local_atm', default: 'local_atm' }), color: '#059669' },
  'beauty': { label: 'Beauty & Salon', icon: Platform.select({ ios: 'scissors', android: 'content_cut', default: 'content_cut' }), color: '#F472B6' },
  'health': { label: 'Health & Pharmacy', icon: Platform.select({ ios: 'cross.case.fill', android: 'local_hospital', default: 'local_hospital' }), color: '#E11D48' },
  'public': { label: 'Public Services', icon: Platform.select({ ios: 'building.2.fill', android: 'location_city', default: 'location_city' }), color: '#64748B' },
  'lodging': { label: 'Hotels & Lodging', icon: Platform.select({ ios: 'bed.double.fill', android: 'hotel', default: 'hotel' }), color: '#4F46E5' },
}
const FILTER_TABS = ['All', ...Object.keys(CATEGORY_UI)]

//the last a bus is out, the same cut-off the trip planner holds every trip to
const LAST_BUS_MIN = 18 * 60 + 30

export default function Explore() {
  const theme = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  
  //cached on the device and only re-read when it is a week old or the rider pulls down. this
  //used to read the whole collection on every visit to the tab
  const { places, loading, refreshing, refresh } = useExplorePlaces()
  const { events, refreshing: refreshingEvents, refresh: refreshEvents } = useExploreEvents()
  const { routes, allStops } = useTransitData()

  //the stops buses really call at today, and when the first one is out - what every event's
  //"can I get there by bus" is measured against
  const servedStops = useMemo(() => servedStopsOf(routes, allStops), [routes, allStops])
  const firstBusMin = useMemo(() => {
    const starts = routes.filter((r: any) => r.isActive !== false && !r.outOfService).map((r: any) => r.runtime?.start ?? 390)
    return starts.length ? Math.min(...starts) : 390
  }, [routes])

  //an event with a place on the map: straight into the trip planner with its venue filled in
  const planTripTo = (e: any) => {
    router.push({ pathname: '/trip', params: { destName: e.venue || e.title, destLat: e.coords[0], destLng: e.coords[1] } })
  }
  const [activeCategory, setActiveCategory] = useState('All')

  // 2. Exact Match Filtering & Sorting
  const filteredPlaces = useMemo(() => {
    let result = places.filter(p => p.active !== false && !p.hidden) // Hides closed or manually hidden places

    if (activeCategory !== 'All') {
      // Looks directly at the 'categories' array from the new Cloud Function
      result = result.filter(p => p.categories?.includes(activeCategory))
    }

    // Sort alphabetically so it's easy to scroll through
    return result.sort((a, b) => a.name.localeCompare(b.name))
  }, [places, activeCategory])

  //the title stays put, the same as on every other tab
  const titleBar = (
    <View>
      {/* Title */}
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>Explore Hub City</Text>
        {/* help on its own, as on Routes and Trip */}
        <HelpButton topic="explore" />
      </View>
    </View>
  )

  //everything above the places, scrolling with them. this used to sit fixed above the list, which
  //was fine for a row of pills, but with the events calendar in it there was no room left for the
  //list - the directory could not be scrolled at all
  const exploreHeader = (
    <View style={{ paddingBottom: 16 }}>
      {/* What's on, as a calendar for the fortnight the sync covers. every event shows, with whether a
          bus can get you there and home: buses stop at 6:30 and do not run at weekends, and a list
          of only what you can reach would hide most evenings without saying why */}
      {events.length > 0 && (
        <>
          <EventCalendar
            events={events}
            servedStops={servedStops}
            firstBusMin={firstBusMin}
            lastBusMin={LAST_BUS_MIN}
            onPlanTrip={planTripTo}
          />
          <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 8, marginHorizontal: 24 }} />
        </>
      )}

      {/* Directory Categories */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Local Directory</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carouselContent}>
          {FILTER_TABS.map(cat => {
            // "All" doesn't have a record in CATEGORY_UI, so handle it manually
            const label = cat === 'All' ? 'All' : CATEGORY_UI[cat]?.label || cat
            const isSelected = activeCategory === cat
            
            return (
              <Pressable
                accessibilityRole="button"
                key={cat}
                onPress={() => setActiveCategory(cat)}
                accessibilityState={{ selected: isSelected }}
                style={[styles.pill, isSelected ? { backgroundColor: theme.text } : { backgroundColor: theme.backgroundElement }]}
              >
                <Text style={[styles.pillText, { color: isSelected ? theme.background : theme.textSecondary }]}>
                  {label}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
      </View>
    </View>
  )

  //only when there is genuinely nothing to show - a first install, before any cache exists.
  //with a cache the list paints immediately, and a spinner in front of data we already hold
  //would be a flash of nothing on every visit to the tab
  if (loading && places.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color="#3B82F6" />
      </View>
    )
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {titleBar}
      <FlatList
        data={filteredPlaces}
        ListHeaderComponent={exploreHeader}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl refreshing={refreshing || refreshingEvents} onRefresh={() => { refresh(); refreshEvents() }} tintColor={theme.textMuted} />
        }
        showsVerticalScrollIndicator={true}
        ItemSeparatorComponent={() => (
          <View
            style={{
              height: StyleSheet.hairlineWidth,
              backgroundColor: theme.border,
              marginHorizontal: 50,
            }}
          />
        )}
        ListEmptyComponent={
          <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 40 }}>
            No active places found in this category.
          </Text>
        }
        renderItem={({ item }) => {
          // Grab the primary category (the first one in the array) to decide the icon
          const primaryCat = item.categories?.[0] || 'food'
          const uiConfig = CATEGORY_UI[primaryCat] || CATEGORY_UI['food']

          return (
            <View style={[styles.placeCard]}>
              {/* Category Tinted Icon Circle */}
              <View style={[styles.iconCircle, { backgroundColor: uiConfig.color + '15' }]}>
                <SymbolView name={uiConfig.icon} tintColor={uiConfig.color} size={22} />
              </View>

              <View style={styles.placeInfo}>
                <Text style={[styles.placeName, { color: theme.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[styles.placeCat, { color: uiConfig.color }]}>
                  {uiConfig.label}
                </Text>
                {item.address && (
                  <Text style={[styles.placeAddress, { color: theme.textMuted }]} numberOfLines={1}>
                    {item.address}
                  </Text>
                )}
              </View>
              
              {/* Go Button -> Sends them to the Trip Planner! */}
              <Pressable
                accessibilityRole="button"
                style={styles.goButton}
                accessibilityLabel={`Plan a trip to ${item.name}`}
                onPress={() => router.push({
                  pathname: '/trip',
                  params: { 
                    destName: item.name, 
                    destLat: item.coords[0], 
                    destLng: item.coords[1] 
                  }
                })}
              >
                <SymbolView name={{ ios: 'location.fill', android: 'my_location' }} tintColor="#fff" size={14} />
                <Text style={styles.goText}>Go</Text>
              </Pressable>
            </View>
            
          )
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 16 },
  headerTitle: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  section: { marginTop: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12, paddingHorizontal: 24 },
  carouselContent: { paddingHorizontal: 24, gap: 12 },
  
  // Event Cards

  // Filters
  pill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  pillText: { fontSize: 13, fontWeight: '700' },

  // Places
  placeCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    padding: 10, 
    borderRadius: 12, 
    marginHorizontal: 15,
    marginBottom: 2,
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeInfo: { flex: 1, paddingRight: 4 },
  placeName: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
  placeCat: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  placeAddress: { fontSize: 12, marginTop: 2 },
  
  // Go Button
  goButton: { 
    backgroundColor: '#3B82F6', 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 14, 
    paddingVertical: 9, 
    borderRadius: 8, 
    gap: 4 
  },
  goText: { color: '#fff', fontWeight: '700', fontSize: 13 },
})