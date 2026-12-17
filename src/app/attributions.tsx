import { View, Text, ScrollView, Pressable, StyleSheet, Linking } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'

// Everything the app shows that somebody else made, and what their licence asks of us in return.
//
// OpenStreetMap is the one with teeth: the ODbL requires the credit to be shown, and Mapbox's
// terms require their own notice wherever a map is drawn. The rest are here because a rider - or
// the city - should be able to find out where a place in this app came from.
type Source = {
  title: string
  body: string
  licence: string
  url?: string
}

const SOURCES: Source[] = [
  {
    title: 'OpenStreetMap',
    body: 'Streets, footpaths and many of the places in Explore come from OpenStreetMap, built by mapping volunteers around the world and here in Mississippi. Its search also places some event venues on the map.',
    licence: '© OpenStreetMap contributors, Open Database Licence (ODbL)',
    url: 'https://www.openstreetmap.org/copyright',
  },
  {
    title: 'Overture Maps Foundation',
    body: 'Place names, categories and opening details in the local directory are drawn from the Overture places dataset.',
    licence: 'Community Data Licence Agreement – Permissive (CDLA-Permissive-2.0)',
    url: 'https://overturemaps.org/',
  },
  {
    title: 'Mapbox',
    body: 'The map itself, the search box that finds your destination, and the walking directions and times are provided by Mapbox.',
    licence: '© Mapbox © OpenStreetMap',
    url: 'https://www.mapbox.com/about/maps/',
  },
  {
    title: 'Hub City Transit',
    body: 'Routes, stops, timetables, service alerts and live bus positions are published by Hub City Transit, the City of Hattiesburg’s transit service. Times are the published timetable, not a guarantee.',
    licence: 'Used with permission',
  },
  //the event calendars Explore's This week strip reads, each from its own published feed rather
  //than copied off a web page. every event card credits its calendar and links to the listing
  {
    title: 'City of Hattiesburg',
    body: 'Events marked "via City of Hattiesburg" come from the City’s public events calendar. Dates, times and details are the City’s, so check the listing before you go.',
    licence: 'Event listings © City of Hattiesburg. Each event links to the original',
    url: 'https://www.hattiesburgms.com/events/',
  },
  {
    title: 'Downtown Hattiesburg',
    body: 'Events marked "via Downtown Hattiesburg" come from the Downtown Hattiesburg events calendar.',
    licence: 'Event listings © Downtown Hattiesburg. Each event links to the original',
    url: 'https://downtownhattiesburg.com/events/',
  },
  {
    title: 'U.S. Census Bureau',
    body: 'Event venues are placed on the map from their street addresses using the Census Bureau’s geocoder, which is how the app works out whether a bus stop is in walking distance.',
    licence: 'Public domain, U.S. Government work',
    url: 'https://geocoding.geo.census.gov/',
  },
  {
    title: 'Icons',
    body: 'Symbols come from Apple’s SF Symbols on iPhone and Google’s Material Symbols on Android.',
    licence: 'SF Symbols: Apple licence · Material Symbols: Apache 2.0',
  },
]

export default function AttributionsScreen() {
  const theme = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, paddingHorizontal: 20 }}
    >
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.closeBtn} hitSlop={12} accessibilityLabel="Close">
        <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={theme.textMuted} size={18} />
      </Pressable>

      <Text style={[styles.title, { color: theme.text }]}>Data and attributions</Text>

      <Text style={[styles.body, { color: theme.textSecondary }]}>
        HCTGo is built on open data, on information published by Hub City Transit, and on
        Hattiesburg's own event calendars. These are the people whose work makes it possible.
      </Text>

      {SOURCES.map((source) => (
        <View key={source.title} style={[styles.row, { borderBottomColor: theme.border }]}>
          <View style={styles.rowHead}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>{source.title}</Text>
            {!!source.url && (
              <Pressable accessibilityRole="link" accessibilityLabel={`Open ${source.title}`} onPress={() => Linking.openURL(source.url!)} hitSlop={10}>
                <SymbolView name={{ ios: 'arrow.up.right', android: 'open_in_new' }} tintColor={theme.textMuted} size={15} />
              </Pressable>
            )}
          </View>
          <Text style={[styles.rowBody, { color: theme.textSecondary }]}>{source.body}</Text>
          <Text style={[styles.licence, { color: theme.textMuted }]}>{source.licence}</Text>
        </View>
      ))}

      <Text style={[styles.footer, { color: theme.textMuted }]}>
        HCTGo is not affiliated with OpenStreetMap, the Overture Maps Foundation or Mapbox.
        Spotted something wrong on the map? OpenStreetMap can be corrected by anyone, and a fix
        there reaches this app at the next data refresh.
      </Text>

      {/* a quiet dedication, left small and faint at the very end so only someone who scrolls all the way finds it */}
      <Text style={[styles.dedication, { color: theme.textMuted }]}>
        Inspired by conversations between Daniels.
      </Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  closeBtn: { alignSelf: 'flex-end', padding: 8, marginBottom: 4 },
  title: { fontSize: 26, fontWeight: '900', letterSpacing: -0.4, marginBottom: 12 },
  body: { fontSize: 15, lineHeight: 22, marginBottom: 8 },
  row: { paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowTitle: { fontSize: 18, fontWeight: '700' },
  rowBody: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  licence: { fontSize: 12, lineHeight: 17, marginTop: 8 },
  footer: { fontSize: 12.5, lineHeight: 18, marginTop: 20 },
  //pushed well below the footer and dimmed, so it reads as an afterthought rather than a credit
  dedication: { fontSize: 11, marginTop: 48, textAlign: 'center', opacity: 0.5 },
})
