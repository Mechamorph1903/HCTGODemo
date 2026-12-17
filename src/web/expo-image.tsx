//expo-image's Image on the web: react-native-web's Image with expo-image's prop names translated.
//animated clips (the tutorial's gifs) play on their own in a browser. vite.config.js points 'expo-image' here
import { Image as RNImage } from 'react-native'

const RESIZE: Record<string, string> = { contain: 'contain', cover: 'cover', fill: 'stretch', none: 'center', 'scale-down': 'contain' }

export function Image({ contentFit, transition, autoplay, cachePolicy, ...props }: any) {
  return <RNImage {...props} resizeMode={RESIZE[contentFit] ?? 'cover'} />
}
