import { View, Text, StyleSheet } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStatus } from '@/hooks/use-status'

type Props = {
  tone: 'danger' | 'warning'
  icon: { ios: string, android: string }
  title: string
  //something short on the right of the title, like how late the buses are
  aside?: string
  message: string
  //what dispatch typed, under the app's own words
  note?: string
  //a second piece of news about the same route, below the first and its note
  more?: string
  //interrupts a screen reader. only for a halt, which changes everything on screen
  urgent?: boolean
}

//the strip across the top of the screen that says how service is running: red when buses are
//stopped, amber when a route is late. one component, so a halt and a delay always look like the
//same kind of news. it takes the status bar's space itself, so whatever sits under it must not
export default function AlertStrip({ tone, icon, title, aside, message, note, more, urgent = false }: Props) {
  const insets = useSafeAreaInsets()
  const status = useStatus()
  const colors = tone === 'danger'
    ? { text: status.dangerText, bg: status.dangerBg, border: status.dangerBorder }
    : { text: status.warningText, bg: status.warningBg, border: status.warningBorder }

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
      style={[styles.strip, { paddingTop: insets.top + 10, backgroundColor: colors.bg, borderBottomColor: colors.border }]}
    >
      <SymbolView name={icon as any} tintColor={colors.text} size={18} />
      <View style={styles.copy}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          {!!aside && <Text style={[styles.aside, { color: colors.text }]}>{aside}</Text>}
        </View>
        <Text style={[styles.message, { color: colors.text }]}>{message}</Text>
        {!!note && (
          <Text style={[styles.message, { color: colors.text }]}>
            <Text style={styles.noteFrom}>Dispatch: </Text>{note}
          </Text>
        )}
        {!!more && <Text style={[styles.message, styles.more, { color: colors.text }]}>{more}</Text>}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1 },
  copy: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  title: { flex: 1, fontSize: 15, fontWeight: '800' },
  aside: { fontSize: 15, fontWeight: '800' },
  message: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  noteFrom: { fontWeight: '800' },
  more: { marginTop: 8 },
})
