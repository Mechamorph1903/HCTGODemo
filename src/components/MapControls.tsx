import { View, Pressable, StyleSheet } from 'react-native'
import { SymbolView } from 'expo-symbols'
import MapboxGL from '@rnmapbox/maps'
import * as Location from 'expo-location'
import { useTheme } from '@/hooks/use-theme'

//Mapbox draws its own logo and its attribution "i" over the map, both bottom-right by default,
//which is exactly where these controls sit - the blue "i" came out from under the reset button.
//Mapbox's terms require both to stay visible, so they move to the bottom left instead of being
//switched off. Spread onto every MapView that renders MapControls, so the two never drift apart.
export const MAP_ORNAMENTS = {
  logoPosition: { bottom: 8, left: 8 },
  attributionPosition: { bottom: 8, left: 96 },
} as const

type Props = {
  cameraRef: React.RefObject<MapboxGL.Camera | null>
  //when provided, shows a reset button that re-frames the map on whatever
  //bounds the screen considers "home" (all stops, the planned trip, etc.)
  onReset?: () => void
}

export default function MapControls({ cameraRef, onReset }: Props) {
  //buttons take the app's surface and ink rather than a fixed white, which sat as bright tiles
  //on the dark basemap
  const theme = useTheme()
  const btn = [styles.btn, { backgroundColor: theme.background, borderColor: theme.border }]

  const zoomIn = () => {
    cameraRef.current?.zoomTo(14, 300)
  }

  const zoomOut = () => {
    cameraRef.current?.zoomTo(11, 300)
  }

  const goToUser = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') return
      const loc = await Location.getCurrentPositionAsync({})
      cameraRef.current?.flyTo([loc.coords.longitude, loc.coords.latitude], 500)
    } catch {}
  }

  return (
    <View style={styles.container}>
      <Pressable accessibilityRole="button" onPress={zoomIn} style={btn} accessibilityLabel="Zoom in">
        <SymbolView name={{ ios: 'plus', android: 'add' }} tintColor={theme.text} size={18} />
      </Pressable>
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <Pressable accessibilityRole="button" onPress={zoomOut} style={btn} accessibilityLabel="Zoom out">
        <SymbolView name={{ ios: 'minus', android: 'remove' }} tintColor={theme.text} size={18} />
      </Pressable>
      <View style={{ height: 8 }} />
      <Pressable accessibilityRole="button" onPress={goToUser} style={btn} accessibilityLabel="Show my location">
        <SymbolView name={{ ios: 'location.fill', android: 'my_location' }} tintColor={theme.text} size={18} />
      </Pressable>
      {onReset && (
        <>
          <View style={{ height: 8 }} />
          <Pressable accessibilityRole="button" onPress={onReset} style={btn} accessibilityLabel="Reset the map view">
            <SymbolView
              name={{ ios: 'arrow.up.left.and.arrow.down.right', android: 'fit_screen' }}
              tintColor={theme.text}
              size={18}
            />
          </Pressable>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { position: 'absolute', right: 12, bottom: 12, alignItems: 'center' },
  btn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 3,
  },
  divider: { width: 30, height: 1 },
})
