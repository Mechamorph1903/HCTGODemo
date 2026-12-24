import { View, StyleSheet } from 'react-native'
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context'
import AlertStrip from '@/components/AlertStrip'
import { useServiceStatus } from '@/context/ServiceStatusContext'
import { WindowInsetsContext } from '@/context/WindowInsetsContext'

//wraps every screen, so a halt is on show wherever the rider happens to be. the banner takes the
//status bar's space itself, and the screens below are told the top inset is already dealt with,
//otherwise each header would leave a second gap under it. the tree is the same halted or not, so
//calling or lifting a halt never remounts the screens or loses a trip in progress
export default function ServiceHaltFrame({ children }: { children: React.ReactNode }) {
  const { halted, message } = useServiceStatus()
  const insets = useSafeAreaInsets()

  return (
    <View style={styles.frame}>
      {halted && (
        <AlertStrip
          urgent
          tone="danger"
          icon={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }}
          title="Buses are not running"
          message={message || 'Hub City Transit has stopped service for now.'}
        />
      )}
      {/* the real ones too, for what is drawn over the banner */}
      <WindowInsetsContext.Provider value={insets}>
        <SafeAreaInsetsContext.Provider value={halted ? { ...insets, top: 0 } : insets}>
          <View style={styles.frame}>{children}</View>
        </SafeAreaInsetsContext.Provider>
      </WindowInsetsContext.Provider>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
})
