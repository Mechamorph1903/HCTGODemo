import { View, Text, Pressable, StyleSheet } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useTransitData } from '@/context/TransitDataContext'
import { useStatus } from '@/hooks/use-status'

//turns a timestamp into something a rider can judge at a glance. exact minutes stop mattering
//once it's hours old, so the wording gets vaguer as the data gets older
const describeAge = (savedAt: number) => {
  const minutes = Math.floor((Date.now() - savedAt) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`

  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

//shown only when we're serving cached routes and stops because the refresh didn't land. a rider
//acting on a stale timetable is a real problem - a stop the dispatcher closed this morning is
//still drawn as open - so we say so plainly rather than letting old data pass as current
export default function StaleDataNotice() {
  const { isStale, lastUpdated, loading, refresh, routes } = useTransitData()
  const status = useStatus()

  //nothing useful to say while the first load is still in flight, or once we're current
  if (loading || !isStale) return null

  const hasData = routes.length > 0

  return (
    <Pressable
      onPress={refresh}
      style={[styles.wrap, { backgroundColor: status.warningBg, borderColor: status.warningBorder }]}
      accessibilityRole="button"
    >
      <SymbolView
        name={{ ios: 'wifi.exclamationmark', android: 'wifi_off' }}
        tintColor={status.warningText}
        size={15}
      />
      <Text style={[styles.text, { color: status.warningText }]}>
        {hasData
          ? `Offline — showing schedules from ${lastUpdated ? describeAge(lastUpdated) : 'earlier'}`
          : 'Offline — no saved schedules yet'}
      </Text>
      <Text style={[styles.action, { color: status.warningText }]}>Retry</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  text: { flex: 1, fontSize: 12.5, fontWeight: '500' },
  action: { fontSize: 12.5, fontWeight: '700' },
})
