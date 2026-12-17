import { Pressable, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useLiveState } from '@/context/BusPositionsContext'
import { useStatus } from '@/hooks/use-status'

//said when buses should be on the map and are not. an empty map reads as "no buses are running" to
//anyone who does not know how the app works, and that is the rider most likely to give up and walk
//away from a stop a bus is about to reach. so this says what is wrong, that the times on screen
//are the timetable's and still worth going by, and gives one big obvious thing to press
export default function LiveBusNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  const { liveState, retry } = useLiveState()
  const status = useStatus()

  if (liveState !== 'unavailable') return null

  return (
    <Pressable
      onPress={retry}
      accessibilityRole="button"
      accessibilityLabel="Live bus locations are not showing right now. Times shown are from the timetable. Try again"
      accessibilityLiveRegion="polite"
      style={[styles.wrap, { backgroundColor: status.warningBg, borderColor: status.warningBorder }, style]}
    >
      <SymbolView name={{ ios: 'location.slash', android: 'location_off' }} tintColor={status.warningText} size={16} />
      <Text style={[styles.text, { color: status.warningText }]}>
        Live bus locations aren't showing right now. Times shown are from the timetable.
      </Text>
      <Text style={[styles.action, { color: status.warningText }]}>Try again</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  text: { flex: 1, fontSize: 13.5, fontWeight: '500', lineHeight: 19 },
  action: { fontSize: 13.5, fontWeight: '700' },
})
