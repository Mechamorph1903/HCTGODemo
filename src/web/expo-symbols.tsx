//SymbolView draws Apple's SF Symbols on iPhone and Google's Material Symbols on Android. the
//phone app already names the Android icon next to every iPhone one, so the web draws that same
//Material Symbol from the material-symbols font. vite.config.js points 'expo-symbols' here
import { Text } from 'react-native'

type Props = {
  name: string | { ios?: string, android?: string, web?: string }
  tintColor?: string
  size?: number
  style?: any
  [key: string]: any
}

export function SymbolView({ name, tintColor, size = 24, style }: Props) {
  const glyph = typeof name === 'string' ? name : (name.web ?? name.android ?? '')
  if (!glyph) return null
  return (
    <Text
      aria-hidden
      selectable={false}
      style={[{
        fontFamily: 'Material Symbols Outlined',
        fontSize: size,
        lineHeight: size,
        width: size,
        height: size,
        color: tintColor,
        overflow: 'hidden',
        textAlign: 'center',
      }, style]}
    >
      {glyph}
    </Text>
  )
}
