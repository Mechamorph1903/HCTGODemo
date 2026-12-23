import { Platform, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '@/hooks/use-theme'

//the top of a page that opens as a sheet, above its title and close button.
//
//on iPhone the sheet is a card that starts below the clock, and the grabber reads as "this pulls
//down", which is how it closes. Android opens the same page full screen, right up under the clock
//and battery, and it does not pull down. so there it leaves that space clear and draws no grabber -
//without it the close button sat under the status bar and could not be tapped
export default function SheetTop() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()

  if (Platform.OS === 'android') return <View style={{ height: insets.top + 12 }} />

  return (
    <View style={styles.wrap}>
      <View style={[styles.grabber, { backgroundColor: theme.border }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
  grabber: { width: 40, height: 4, borderRadius: 2 },
})
