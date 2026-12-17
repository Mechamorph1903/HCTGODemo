import { Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'

// The "i" that sits in a screen's header. Every one of them opens the same tutorial sheet and
// names the topic it should scroll to, so help lives in one file rather than five.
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
      <SymbolView
        name={{ ios: 'info.circle', android: 'info' }}
        tintColor={theme.textMuted}
        size={size}
      />
    </Pressable>
  )
}
