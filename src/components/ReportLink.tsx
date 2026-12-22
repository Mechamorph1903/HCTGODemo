import { Pressable, StyleSheet, Text } from 'react-native'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'

//the line at the bottom of a route or trip page that opens the feedback form. routes are the ids
//of the ones on screen, so the report says which route it is about without the rider typing it
export default function ReportLink({ routes = [] }: { routes?: string[] }) {
  const theme = useTheme()
  const router = useRouter()

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Is there a problem? Report something"
      onPress={() => router.push({ pathname: '/feedback', params: routes.length ? { routes: routes.join(',') } : {} } as any)}
      style={styles.link}
    >
      <SymbolView name={{ ios: 'exclamationmark.bubble', android: 'feedback' }} tintColor={theme.textMuted} size={16} />
      <Text style={[styles.text, { color: theme.textSecondary }]}>
        Is there a problem? <Text style={[styles.action, { color: theme.text }]}>Report something</Text>
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, marginTop: 16 },
  text: { fontSize: 14 },
  action: { fontWeight: '700', textDecorationLine: 'underline' },
})
