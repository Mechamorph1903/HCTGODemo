import { useState } from 'react'
import { View, Text, Pressable, Modal, ScrollView, StatusBar, StyleSheet, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'

//what a stop looks like from the street, so a rider knows the pole when they get there. opened by
//tapping a stop's name on the route page; tapping the photo itself opens it full screen.
//
//the photo is downloaded the first time it is opened and kept on the phone (cachePolicy), so
//opening it again - or full screen, which uses the same copy - costs nothing and works with no
//signal. a photo replaced on the dashboard gets a new address, so the phone fetches the new one.
export default function StopPhoto({ url, name }: { url: string | null, name: string }) {
  const theme = useTheme()
  //an address the phone could not load: the file was replaced since this copy of the data, or
  //there is no signal and it was never downloaded
  const [failed, setFailed] = useState(false)
  const [full, setFull] = useState(false)

  if (!url || failed) {
    return (
      <View style={[styles.box, styles.empty, { backgroundColor: theme.backgroundElement }]}>
        <Text style={{ fontSize: 13, color: theme.textMuted }}>
          {url ? 'The photo could not load right now.' : 'Photo not uploaded yet.'}
        </Text>
      </View>
    )
  }

  return (
    <>
      <Pressable
        onPress={() => setFull(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={`Photo of the stop at ${name}`}
        accessibilityHint="Opens the photo full screen"
      >
        <Image
          source={{ uri: url }}
          style={[styles.box, { backgroundColor: theme.backgroundElement }]}
          contentFit="cover"
          transition={200}
          cachePolicy="memory-disk"
          onError={() => setFailed(true)}
        />
        {/* says the photo opens bigger - the box crops it to fit the list */}
        <View style={styles.expandHint} pointerEvents="none">
          <SymbolView name={{ ios: 'arrow.up.left.and.arrow.down.right', android: 'open_in_full' }} tintColor="#ffffff" size={14} />
        </View>
      </Pressable>

      {full && <FullPhoto url={url} name={name} onClose={() => setFull(false)} />}
    </>
  )
}

//the whole photo, uncropped, on black over everything else, with an X to close. android's back
//button closes it too (onRequestClose). on iPhone it can be pinched to zoom: a ScrollView zooms
//natively there; android's does not, so there it shows the whole photo at screen size
function FullPhoto({ url, name, onClose }: { url: string, name: string, onClose: () => void }) {
  const insets = useSafeAreaInsets()

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent supportedOrientations={['portrait', 'landscape']}>
      {/* black behind the photo in either theme, so the clock and battery are white here */}
      <StatusBar barStyle="light-content" />
      <View style={styles.fullWrap}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1 }}
          maximumZoomScale={Platform.OS === 'ios' ? 4 : 1}
          minimumZoomScale={1}
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={{ uri: url }}
            style={{ flex: 1 }}
            contentFit="contain"
            cachePolicy="memory-disk"
            accessibilityLabel={`Photo of the stop at ${name}`}
          />
        </ScrollView>

        <Text style={[styles.caption, { bottom: insets.bottom + 16 }]} numberOfLines={2}>{name}</Text>

        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
          hitSlop={12}
          style={[styles.close, { top: insets.top + 12 }]}
        >
          <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor="#ffffff" size={18} />
        </Pressable>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  box: { width: '100%', height: 200, borderRadius: 10, marginTop: 10 },
  empty: { height: 64, alignItems: 'center', justifyContent: 'center' },
  expandHint: { position: 'absolute', right: 8, bottom: 8, padding: 6, borderRadius: 999, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  fullWrap: { flex: 1, backgroundColor: '#000000' },
  //a dark disc, so the X shows over the bright parts of a photo too
  close: { position: 'absolute', right: 16, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.18)' },
  caption: { position: 'absolute', left: 20, right: 20, textAlign: 'center', color: '#ffffff', fontSize: 15, fontWeight: '600' },
})
