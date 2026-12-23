import { useRef } from 'react'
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

//how long one press takes to glide a level closer or further
const ZOOM_MS = 300

type Props = {
  //the map itself, which is the only thing that knows how far in it is after a pinch
  mapRef: React.RefObject<MapboxGL.MapView | null>
  cameraRef: React.RefObject<MapboxGL.Camera | null>
  //when provided, shows a reset button that re-frames the map on whatever
  //bounds the screen considers "home" (all stops, the planned trip, etc.)
  onReset?: () => void
}

export default function MapControls({ mapRef, cameraRef, onReset }: Props) {
  //buttons take the app's surface and ink rather than a fixed white, which sat as bright tiles
  //on the dark basemap
  const theme = useTheme()
  const btn = [styles.btn, { backgroundColor: theme.background, borderColor: theme.border }]

  //one level from wherever the map is now. a second press while it is still gliding counts from where
  //it is heading, or quick presses would each start from halfway and add up to less than they should
  const heading = useRef({ zoom: 0, at: 0 })
  const zoomBy = async (step: number) => {
    try {
      const gliding = Date.now() - heading.current.at < ZOOM_MS
      const from = gliding ? heading.current.zoom : await mapRef.current?.getZoom()
      if (from == null) return
      //0 to 22 is as far as Mapbox goes
      const zoom = Math.min(22, Math.max(0, from + step))
      heading.current = { zoom, at: Date.now() }
      cameraRef.current?.zoomTo(zoom, ZOOM_MS)
    } catch {}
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
      <Pressable accessibilityRole="button" onPress={() => zoomBy(1)} style={btn} accessibilityLabel="Zoom in">
        <SymbolView name={{ ios: 'plus', android: 'add' }} tintColor={theme.text} size={18} />
      </Pressable>
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <Pressable accessibilityRole="button" onPress={() => zoomBy(-1)} style={btn} accessibilityLabel="Zoom out">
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
