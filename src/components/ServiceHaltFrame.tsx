import { View, Text, StyleSheet } from 'react-native'
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context'
import { SymbolView } from 'expo-symbols'
import { useServiceStatus } from '@/context/ServiceStatusContext'
import { useStatus } from '@/hooks/use-status'

//wraps every screen, so a halt is on show wherever the rider happens to be. the banner takes the
//status bar's space itself, and the screens below are told the top inset is already dealt with,
//otherwise each header would leave a second gap under it. the tree is the same halted or not, so
//calling or lifting a halt never remounts the screens or loses a trip in progress
export default function ServiceHaltFrame({ children }: { children: React.ReactNode }) {
  const { halted, message } = useServiceStatus()
  const insets = useSafeAreaInsets()
  const status = useStatus()

  return (
    <View style={styles.frame}>
      {halted && (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[styles.banner, { paddingTop: insets.top + 10, backgroundColor: status.dangerBg, borderBottomColor: status.dangerBorder }]}
        >
          <SymbolView name={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }} tintColor={status.dangerText} size={18} />
          <View style={styles.copy}>
            <Text style={[styles.title, { color: status.dangerText }]}>Buses are not running</Text>
            <Text style={[styles.message, { color: status.dangerText }]}>
              {message || 'Hub City Transit has stopped service for now.'}
            </Text>
          </View>
        </View>
      )}
      <SafeAreaInsetsContext.Provider value={halted ? { ...insets, top: 0 } : insets}>
        <View style={styles.frame}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1 },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '800' },
  message: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
})
