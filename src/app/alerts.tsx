import { useEffect, useState, useMemo } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { db } from '@/data/firebase'
import { collection, query, orderBy, onSnapshot, limit } from 'firebase/firestore'
import { useTransitData } from '@/context/TransitDataContext'
import { useTheme } from '@/hooks/use-theme'
import { useThemeContext } from '@/context/ThemeContext'

//the colour of the priority label, in a light and a dark variant. priority is carried by the
//label's text alone - alerts are plain rows on the page's own background, with no card, fill or
//coloured edge, so nothing about the layout changes with the theme
const priorityAccent: Record<string, { light: string; dark: string }> = {
  high: { light: '#DC2626', dark: '#F87171' },
  medium: { light: '#D97706', dark: '#FBBF24' },
  low: { light: '#2563EB', dark: '#60A5FA' },
}

//a badge rather than a "Critical:" prefix on the subject. prefixing edits the dispatcher's own
//words, and doubles up the moment someone types "Critical:" themselves - which they will, since
//that is how you write an urgent subject line
const priorityLabels: Record<string, string> = {
  high: 'Critical',
  medium: 'Important',
}

//dispatchers type in a hurry, so subjects arrive as "buses delayed" as often as "Buses delayed"
const capitalise = (text: string) => {
  if (!text) return ''
  const trimmed = text.trim()
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

//"Today" and "Yesterday" are what a rider actually wants to read. beyond that a weekday name is
//still meaningful for about a week, and older than that needs a real date
const dayLabel = (date: Date) => {
  const now = new Date()
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86400000)

  if (daysAgo <= 0) return 'Today'
  if (daysAgo === 1) return 'Yesterday'
  if (daysAgo < 7) return date.toLocaleDateString(undefined, { weekday: 'long' })

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}

const timeLabel = (date: Date) =>
  date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export default function AlertsPage() {
  const theme = useTheme()
  const { isDark } = useThemeContext()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { routes } = useTransitData()
  const [alerts, setAlerts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  //nothing arrives to tell us an alert has expired — its expiry simply passes — so the list
  //re-evaluates on a timer. purely local, no reads
  const [nowTick, setNowTick] = useState(Date.now())

  //alerts store route ids in `buses`, so without this the screen listed raw ids like "gold-2"
  const routeLookup = useMemo(() => {
    const map: Record<string, any> = {}
    for (const r of routes) map[r.id] = r
    return map
  }, [routes])

  useEffect(() => {
    //the newest 50, not every alert ever posted. a listener bills one read per document it
    //returns, so the whole history made this screen cost more every week the app was in service -
    //a year of alerts is hundreds of reads each time someone opens it, for posts nobody scrolls
    //back to. fifty is weeks of service changes, more than anyone reads
    const alertsQuery = query(collection(db, "alerts"), orderBy("createdAt", "desc"), limit(50))
    const unsubscribe = onSnapshot(alertsQuery, (snapshot) => {
      const cloudAlerts: any[] = []
      snapshot.forEach((doc) => { cloudAlerts.push({ id: doc.id, ...doc.data() }) })
      setAlerts(cloudAlerts)
      setLoading(false)
    }, (error) => {
      console.error("Error listening to alerts: ", error)
      setLoading(false)
    })
    return () => unsubscribe()
  }, [])

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60000)
    return () => clearInterval(t)
  }, [])

  //flattened into one list of dividers and cards so the dividers fall in document order rather
  //than needing a nested map. alerts already arrive newest first, so a day change means a new
  //divider. an alert written moments ago can have a null createdAt until the server stamps it,
  //so those group under today rather than crashing on .toDate()
  const items = useMemo(() => {
    const out: any[] = []
    let lastDay: number | null = null

    //Firestore's TTL policy deletes expired documents up to 72 hours late, and it is best
    //effort — so an alert set to expire in a day could sit in the collection for four. Hiding
    //them here is what makes the expiry the dispatcher chose actually mean something; TTL is
    //then just storage cleanup rather than the thing riders depend on.
    const live = alerts.filter((a) => {
      const expiry = a.expiresAt?.toMillis?.()
      return !expiry || expiry > nowTick
    })

    for (const alert of live) {
      const date: Date = alert.createdAt?.toDate?.() ?? new Date()
      const day = startOfDay(date)
      if (day !== lastDay) {
        out.push({ kind: 'divider', key: `d-${day}`, label: dayLabel(date) })
        lastDay = day
      }
      out.push({ kind: 'alert', key: alert.id, alert, date })
    }

    return out
  }, [alerts, nowTick])

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color="#3B82F6" style={{ marginTop: 40 }} />
      </View>
    )
  }

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.background }]} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: theme.border }]}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} accessibilityLabel="Go back">
          <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} tintColor={theme.textSecondary} size={22} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>Alerts</Text>
        <View style={{ width: 22 }} />
      </View>

      <View style={styles.list}>
        {items.length > 0 ? items.map((item) => {
          //a day is a heading over a rule, the same way sections read in the admin dashboard
          if (item.kind === 'divider') {
            return (
              <Text key={item.key} style={[styles.dayHeading, { color: theme.text, borderBottomColor: theme.border }]}>
                {item.label}
              </Text>
            )
          }

          const { alert, date } = item
          const accentPair = priorityAccent[alert.priority] ?? priorityAccent.low
          const accent = isDark ? accentPair.dark : accentPair.light
          const label = priorityLabels[alert.priority]

          return (
            <View key={item.key} style={[styles.alertRow, { borderBottomColor: theme.border }]}>
              {/* only when there is something to say - a routine alert starts straight at its
                  subject instead of under an empty line held open for a label it doesn't have */}
              {label && (
                <Text style={[styles.priorityText, { color: accent }]}>{label.toUpperCase()}</Text>
              )}

              <View style={styles.subjectRow}>
                <Text style={[styles.alertSubject, { color: theme.text }]}>{capitalise(alert.subject)}</Text>
                <Text style={[styles.timeText, { color: theme.textMuted }]}>{timeLabel(date)}</Text>
              </View>
              <Text style={[styles.alertMessage, { color: theme.textSecondary }]}>{alert.message}</Text>

              {alert.buses?.length > 0 && (
                <View style={styles.busRow}>
                  {alert.buses.map((routeId: string) => {
                    const route = routeLookup[routeId]
                    return (
                      <Pressable accessibilityRole="button" key={routeId} style={styles.bus} onPress={() => router.push(`/route/${routeId}` as any)}>
                        <View style={[styles.busDot, { backgroundColor: route?.color ?? theme.textMuted }]} />
                        <Text style={[styles.busName, { color: theme.textSecondary }]}>
                          {capitalise(route?.name ?? routeId)}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              )}
            </View>
          )
        }) : (
          <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 40 }}>No new alerts right now.</Text>
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingBottom: 12, borderBottomWidth: 1 },
  headerTitle: { fontWeight: 'bold', fontSize: 18 },
  list: { paddingHorizontal: 20, paddingBottom: 8 },

  dayHeading: { fontSize: 20, fontWeight: '800', paddingTop: 24, paddingBottom: 8, borderBottomWidth: 1 },

  alertRow: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  priorityText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 3 },
  subjectRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginBottom: 3 },
  alertSubject: { flex: 1, fontSize: 16, fontWeight: '700' },
  timeText: { fontSize: 12, fontWeight: '600' },
  alertMessage: { fontSize: 14, lineHeight: 20 },

  busRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6, marginTop: 10 },
  bus: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  busDot: { width: 8, height: 8, borderRadius: 4 },
  busName: { fontSize: 13, fontWeight: '600' },
})
