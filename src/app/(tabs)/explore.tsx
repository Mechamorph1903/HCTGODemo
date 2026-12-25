import { useRef, useState, useMemo } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, FlatList, RefreshControl, TextInput } from 'react-native'
import EventCalendar from '@/components/EventCalendar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import { useThemeContext } from '@/context/ThemeContext'
import { useSchools } from '@/hooks/useSchools'
import HelpButton from '@/components/HelpButton'
import PlaceIcon from '@/components/PlaceIcon'
import { useExplorePlaces } from '@/hooks/useExplorePlaces'
import { useExploreEvents } from '@/hooks/useExploreEvents'
import { useTransitData } from '@/context/TransitDataContext'
import { servedStopsOf } from '@/utils/eventReach'
import { indexDirectory, searchDirectory } from '@/utils/directorySearch'
import { cleanText, MAX_SEARCH_LENGTH } from '@/utils/cleanText'

// 1. The Clean UI Lookup Table
// Keys must exactly match the group categories defined in your Cloud Function
// Icons name both platforms: a plain string only ever draws on iPhone, and Android gets nothing
//the filters are shown in this order: food first, then school since students ride the most, then
//home, then errands, then going out, then the rest
const CATEGORY_UI: Record<string, { label: string, icon: any, color: string }> = {
  'food': { label: 'Food & Drink', icon: { ios: 'fork.knife', android: 'restaurant' }, color: '#F59E0B' },
  'coffee': { label: 'Coffee', icon: { ios: 'cup.and.saucer.fill', android: 'local_cafe' }, color: '#B45309' },
  'campus': { label: 'Education', icon: { ios: 'graduationcap.fill', android: 'school' }, color: '#3B82F6' },
  'study': { label: 'Books & Study', icon: { ios: 'book.fill', android: 'menu_book' }, color: '#EF4444' },
  'residential': { label: 'Residential', icon: { ios: 'house.fill', android: 'home' }, color: '#0D9488' },
  'shopping': { label: 'Shopping', icon: { ios: 'bag.fill', android: 'shopping_bag' }, color: '#8B5CF6' },
  'health': { label: 'Health & Pharmacy', icon: { ios: 'cross.case.fill', android: 'local_hospital' }, color: '#E11D48' },
  'banks': { label: 'Banks & ATMs', icon: { ios: 'dollarsign.circle.fill', android: 'local_atm' }, color: '#059669' },
  'public': { label: 'Public Services', icon: { ios: 'building.2.fill', android: 'location_city' }, color: '#64748B' },
  'beauty': { label: 'Beauty & Salon', icon: { ios: 'scissors', android: 'content_cut' }, color: '#F472B6' },
  'outdoors': { label: 'Parks & Rec', icon: { ios: 'tree.fill', android: 'park' }, color: '#10B981' },
  'sports': { label: 'Sports & Gyms', icon: { ios: 'figure.run', android: 'fitness_center' }, color: '#f97316' },
  'entertainment': { label: 'Entertainment', icon: { ios: 'ticket.fill', android: 'local_activity' }, color: '#F43F5E' },
  'arts': { label: 'Arts & Culture', icon: { ios: 'paintpalette.fill', android: 'palette' }, color: '#EC4899' },
  'attractions': { label: 'Attractions', icon: { ios: 'star.fill', android: 'local_play' }, color: '#D946EF' },
  'worship': { label: 'Places of Worship', icon: { ios: 'building.columns.fill', android: 'church', web: 'account_balance' }, color: '#6366F1' },
  'lodging': { label: 'Hotels & Lodging', icon: { ios: 'bed.double.fill', android: 'hotel' }, color: '#4F46E5' },
}
const FILTER_TABS = ['All', ...Object.keys(CATEGORY_UI)]

//the last a bus is out, the same cut-off the trip planner holds every trip to
const LAST_BUS_MIN = 18 * 60 + 30

//the directory's title, search and filters are the list's first row, because a row is what a list can pin
const FILTERS_ROW = { id: 'directory-filters' }

export default function Explore() {
  const theme = useTheme()
  const { isDark } = useThemeContext()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  
  //cached on the device and only re-read when it is a week old or the rider pulls down. this
  //used to read the whole collection on every visit to the tab
  const { places, loading, refreshing, refresh } = useExplorePlaces()
  const { events, refreshing: refreshingEvents, refresh: refreshEvents } = useExploreEvents()
  const { schoolOf, refresh: refreshSchools } = useSchools()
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
  const [query, setQuery] = useState('')

  const listRef = useRef<FlatList>(null)
  const scrollY = useRef(0)
  //how far down the filters start, and how tall the list is on screen
  const [calendarHeight, setCalendarHeight] = useState(0)
  const [listHeight, setListHeight] = useState(0)

  //with the filters pinned, a new category or search starts from its first place rather than however
  //far down the last one had been scrolled
  const backToFirstPlace = () => {
    if (scrollY.current > calendarHeight) listRef.current?.scrollToOffset({ offset: calendarHeight, animated: false })
  }
  const chooseCategory = (cat: string) => {
    setActiveCategory(cat)
    backToFirstPlace()
  }
  const search = (text: string) => {
    setQuery(cleanText(text))
    backToFirstPlace()
  }
  //brings the search box to the top as the keyboard opens, or the results would be under the keyboard
  const showSearch = () => {
    if (scrollY.current < calendarHeight) listRef.current?.scrollToOffset({ offset: calendarHeight, animated: true })
  }

  // 2. Exact Match Filtering & Sorting
  const directory = useMemo(
    () => indexDirectory(places.filter((p: any) => p.active !== false && !p.hidden)), // Hides closed or manually hidden places
    [places]
  )
  const filteredPlaces = useMemo(() => {
    //the search looks inside whichever category is chosen, and through everything on All
    let result: any[] = searchDirectory(directory, query)

    if (activeCategory !== 'All') {
      // Looks directly at the 'categories' array from the new Cloud Function
      result = result.filter(p => p.categories?.includes(activeCategory))
    }

    // Sort alphabetically so it's easy to scroll through
    return result.sort((a, b) => a.name.localeCompare(b.name))
  }, [directory, query, activeCategory])
  const rows = useMemo(() => [FILTERS_ROW, ...filteredPlaces], [filteredPlaces])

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

  //the calendar scrolls away with the page. fixed above the list, it left no room for the directory
  const exploreHeader = (
    <View onLayout={(e) => setCalendarHeight(e.nativeEvent.layout.height)}>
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
    </View>
  )

  //pinned to the top once the rider scrolls down to it, so only the places move from there on. it
  //needs a solid background, since the places slide underneath
  const directoryFilters = (
    <View style={[styles.section, { backgroundColor: theme.background, borderBottomColor: theme.border }]}>
      <Text style={[styles.sectionTitle, { color: theme.text }]}>Local Directory</Text>
      <View style={[styles.searchBox, { backgroundColor: theme.inputBackground }]}>
        <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} tintColor={theme.textMuted} size={18} />
        <TextInput
          value={query}
          onChangeText={search}
          onFocus={showSearch}
          maxLength={MAX_SEARCH_LENGTH}
          placeholder={activeCategory === 'All' ? 'Search places' : `Search ${CATEGORY_UI[activeCategory].label}`}
          placeholderTextColor={theme.textMuted}
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={activeCategory === 'All' ? 'Search the local directory' : `Search ${CATEGORY_UI[activeCategory].label}`}
          style={[styles.searchInput, { color: theme.text }]}
        />
        {query.length > 0 && (
          <Pressable accessibilityRole="button" onPress={() => search('')} hitSlop={10} accessibilityLabel="Clear search">
            <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel' }} tintColor={theme.textMuted} size={18} />
          </Pressable>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.carouselContent}>
        {FILTER_TABS.map(cat => {
          // "All" doesn't have a record in CATEGORY_UI, so handle it manually
          const label = cat === 'All' ? 'All' : CATEGORY_UI[cat]?.label || cat
          const isSelected = activeCategory === cat
          
          return (
            <Pressable
              accessibilityRole="button"
              key={cat}
              onPress={() => chooseCategory(cat)}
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
        ref={listRef}
        data={rows as any[]}
        ListHeaderComponent={exploreHeader}
        //the calendar is 0, so the filters row is 1
        stickyHeaderIndices={[1]}
        onLayout={(e) => setListHeight(e.nativeEvent.layout.height)}
        onScroll={(e) => { scrollY.current = e.nativeEvent.contentOffset.y }}
        scrollEventThrottle={16}
        //the first tap on Go or a filter works with the keyboard up, and scrolling puts it away
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        keyExtractor={(item) => item.id}
        //always tall enough to keep the filters pinned. without it, a category with three places would
        //pull the page back up and move the filters out from under the rider's finger
        contentContainerStyle={{ paddingBottom: 40, minHeight: calendarHeight + listHeight }}
        refreshControl={
          <RefreshControl refreshing={refreshing || refreshingEvents} onRefresh={() => { refresh(); refreshEvents(); refreshSchools() }} tintColor={theme.textMuted} />
        }
        showsVerticalScrollIndicator={true}
        ItemSeparatorComponent={({ leadingItem }) => leadingItem === FILTERS_ROW ? null : (
          <View
            style={{
              height: StyleSheet.hairlineWidth,
              backgroundColor: theme.border,
              marginHorizontal: 50,
            }}
          />
        )}
        //not ListEmptyComponent: with the filters as a row, the list is never empty
        ListFooterComponent={filteredPlaces.length > 0 ? null :
          <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 40, marginHorizontal: 24 }}>
            {!query.trim()
              ? 'No active places found in this category.'
              : activeCategory === 'All'
                ? `Nothing in the directory matches “${query.trim()}”.`
                : `Nothing in ${CATEGORY_UI[activeCategory].label} matches “${query.trim()}”. Tap All to search every category.`}
          </Text>
        }
        renderItem={({ item }) => {
          if (item === FILTERS_ROW) return directoryFilters

          // Grab the primary category (the first one in the array) to decide the icon
          const primaryCat = item.categories?.[0] || 'food'
          const uiConfig = CATEGORY_UI[primaryCat] || CATEGORY_UI['food']
          //a school's places keep their icon but wear the school's colours
          const school = schoolOf(item.name)
          const labelColor = school ? (isDark ? school.textDark : school.textLight) : uiConfig.color

          return (
            <View style={[styles.placeCard]}>
              {/* its own logo, then its school's, then the category's icon */}
              <PlaceIcon
                logo={item.logo ?? school?.logo}
                icon={uiConfig.icon}
                color={school?.icon ?? uiConfig.color}
                background={school?.circle ?? uiConfig.color + '15'}
              />

              <View style={styles.placeInfo}>
                <Text style={[styles.placeName, { color: theme.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[styles.placeCat, { color: labelColor }]}>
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
  section: { paddingTop: 8, paddingBottom: 12, marginBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12, paddingHorizontal: 24 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, marginHorizontal: 24, marginBottom: 12, paddingHorizontal: 14, borderRadius: 12 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 0 },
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