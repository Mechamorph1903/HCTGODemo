import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'

// The tutorial button that sits in a screen's header. Every one of them opens the same tutorial
// sheet and names the topic it should scroll to, so help lives in one file rather than five.
// drawn as a book with a pointing finger over its corner rather than an "i", which belongs to the
// info page (fares, contact) and was being mistaken for it
export default function HelpButton({ topic, size = 20 }: { topic: string, size?: number }) {
  const router = useRouter()
  const theme = useTheme()

  return (
    <Pressable
      onPress={() => router.push(`/tutorial?topic=${topic}` as any)}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="How this screen works"
    >
      <View style={{ width: size + 4, height: size + 2 }}>
        <SymbolView
          name={{ ios: 'book', android: 'menu_book' }}
          tintColor={theme.textMuted}
          size={size}
        />
        {/* the finger sits on a disc of the page colour, so the book's lines do not run through it */}
        <View style={{
          position: 'absolute', right: -2, bottom: -3,
          borderRadius: size, backgroundColor: theme.background, padding: 1,
        }}>
          <SymbolView
            name={{ ios: 'hand.point.up.left.fill', android: 'touch_app' }}
            tintColor={theme.textMuted}
            size={Math.round(size * 0.62)}
          />
        </View>
      </View>
    </Pressable>
  )
}
