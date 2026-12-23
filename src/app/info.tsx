import { useEffect, useState } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, Linking, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import { useTransitData } from '@/context/TransitDataContext'
import { loadCachedFares, faresNeedFetch, fetchFares } from '@/utils/fareStore'
import { useContact } from '@/hooks/useContact'
import { ContactRows, LinkRows } from '@/components/ContactDetails'

export default function InfoPage() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()

  //read from fareType rather than hardcoding. the driver app logs fares against the same
  //collection, so a price typed here and a price charged on the bus cannot drift apart —
  //and a fare change becomes a dashboard edit instead of an app release
  const [fares, setFares] = useState<any[] | null>(null)
  const { faresVersion } = useTransitData()
  //phone, email, address, websites and socials, as set on the dashboard's Info page
  const contact = useContact()

  //the copy on the phone first, so the page fills at once and works with no signal. fareType is
  //only read again when there is no copy, it is a month old, or dispatch has changed a fare since
  //it was saved - which faresVersion says, and which re-runs this the moment it changes
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const saved = await loadCachedFares()
      if (cancelled) return
      if (saved) setFares(saved.fares)
      if (!faresNeedFetch(saved, faresVersion)) return
      try {
        const fresh = await fetchFares()
        if (!cancelled) setFares(fresh.fares)
      } catch (error) {
        console.error("Error loading fare types: ", error)
        //an old copy is better than nothing; only with none at all does the page say so
        if (!cancelled && !saved) setFares([])
      }
    }
    load()
    return () => { cancelled = true }
  }, [faresVersion])

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.background }]} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: theme.border }]}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} accessibilityLabel="Go back">
          <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} tintColor={theme.textSecondary} size={22} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>Information</Text>
        <View style={{ width: 22 }} />
      </View>

      <View style={styles.sections}>
        {/* Fares */}
        <View style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Fares</Text>
          <Text style={{ color: theme.textSecondary, marginBottom: 12 }}>
            Reduced and free fares are available for eligible riders with ID.
          </Text>

          {fares === null ? (
            <ActivityIndicator color="#3B82F6" style={{ marginVertical: 20 }} />
          ) : fares.length === 0 ? (
            <Text style={{ color: theme.textMuted, fontSize: 13, marginBottom: 4 }}>
              Fare information is unavailable right now. Check hubcitytransit.com or ask your driver.
            </Text>
          ) : (
            fares.map((fare, i) => (
              <View
                key={fare.id}
                style={[
                  styles.fareRow,
                  i < fares.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fareLabel, { color: theme.text }]}>{fare.label}</Text>
                  {!!fare.description && (
                    <Text style={[styles.fareDesc, { color: theme.textMuted }]}>{fare.description}</Text>
                  )}
                </View>
                <Text style={[styles.farePrice, { color: theme.text }]}>
                  ${Number(fare.price ?? 0).toFixed(2)}
                </Text>
              </View>
            ))
          )}
          <View style={styles.infoBox}>
            <View style={{display: "flex", flexDirection: "row" ,alignItems: "center", justifyContent: "flex-start", gap: 8, borderBottomColor: theme.border, borderBottomWidth: 2}}>
              <SymbolView name={{ ios: 'info.circle.fill', android: 'info' }} tintColor="rgba(59, 131, 246, 0.74)" size={22} />
              <Text style={{ fontSize: 20, fontWeight: '600', color: theme.text}}>Note</Text>
            </View>

            <View>
              <Text style={styles.infoText}>Pay as you board bus. Exact change only; Drivers do not possess change.</Text>
              <Text style={[styles.infoText, { marginTop: 8 }]}>If using reduced or free fare, please have ID in hand before boarding bus to reduce delay.</Text>
            </View> 
          </View>
        </View>

        <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 16 }} />

        {/* Runtime */}
        <View style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Runtime</Text>
          <Text style={{ color: theme.textSecondary }}>
            Hub City Transit buses run from 6:00 AM until 6:30 PM, Monday through Friday.
          </Text>
          <View style={[styles.infoBox, { marginTop: 12 }]}>
            <View style={{display: "flex", flexDirection: "row" ,alignItems: "center", justifyContent: "flex-start", gap: 8, borderBottomColor: theme.border, borderBottomWidth: 2}}>
              <SymbolView name={{ ios: 'info.circle.fill', android: 'info' }} tintColor="rgba(59, 131, 246, 0.74)" size={22} />
              <Text style={{ fontSize: 20, fontWeight: '600', color: theme.text}}>Note</Text>
            </View>
            <Text style={styles.infoText}>
              Buses do not run on: New Year's Day, MLK Jr. Day, Good Friday, Memorial Day, Fourth of July, Labor Day, Veteran's Day, Thanksgiving Day, and Christmas Day.
            </Text>
          </View>
        </View>

        <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 16 }} />

        {/* Accessibility. the same two parts and links as the Rider information page on HCT's site */}
        <View style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Accessibility</Text>
          <Text style={{ color: theme.textSecondary }}>
            HCT buses are accessible. If you need an accommodation, or had a problem getting on or riding because of a disability, HCT can help.
          </Text>
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://hubcitytransit.com/accessibility/')} style={styles.linkBtn}>
            <Text style={styles.linkText}>ADA accessibility</Text>
          </Pressable>

          <Text accessibilityRole="header" style={[styles.partTitle, { color: theme.text }]}>Paratransit</Text>
          <Text style={{ color: theme.textSecondary }}>
            Shared-ride, door-to-door service for riders who cannot use fixed-route buses because of a disability. Operates within ¾ mile of HCT routes in accordance with the ADA. You apply first, then schedule rides ahead of time.
          </Text>
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://hubcitytransit.com/paratransit/')} style={styles.linkBtn}>
            <Text style={styles.linkText}>Paratransit</Text>
          </Pressable>
        </View>

        <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 16 }} />

        {/* Contact */}
        <View style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Contact</Text>
          <ContactRows contact={contact} />
        </View>

        <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 16 }} />

        {/* Websites and socials */}
        <View style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Website and socials</Text>
          <LinkRows contact={contact} />
        </View>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingBottom: 12, borderBottomWidth: 1 },
  headerTitle: { fontWeight: 'bold', fontSize: 18 },
  sections: { padding: 16, gap: 16 },
  card: { borderWidth: 0, padding: 8 },
  cardTitle: { fontSize: 25, fontWeight: '600', marginBottom: 12 },
  partTitle: { fontSize: 18, fontWeight: '600', marginTop: 24, marginBottom: 6 },
  fareRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingVertical: 12 },
  fareLabel: { fontSize: 18, fontWeight: '500' },
  fareDesc: { fontSize: 15, marginTop: 2 },
  farePrice: { fontSize: 18, fontWeight: 'bold' },
  infoBox: { marginTop: 16, borderRadius: 12, padding: 10, backgroundColor: "#60bced2d" },
  infoText: { fontSize: 15, color: '#2563EB', fontWeight: "600", lineHeight: 22, paddingLeft: 9, marginTop: 8},
  linkBtn: { marginTop: 16, borderWidth: 1, borderColor: '#3B82F6', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 20, alignSelf: 'flex-start' },
  linkText: { color: '#3B82F6', fontSize: 14, fontWeight: '500' },
})
