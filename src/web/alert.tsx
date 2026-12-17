//Alert.alert for the web. react-native-web ships it as a no-op, which would make "remove home?"
//and the home/work menu on the trip screen silently do nothing. this keeps the same call
//(title, message, buttons) and shows it as a small dialog drawn by AlertHost in App.tsx
import { useEffect, useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native-web'
import { useTheme } from '@/hooks/use-theme'

type AlertButton = { text?: string, style?: 'default' | 'cancel' | 'destructive', onPress?: () => void }
type AlertRequest = { title: string, message?: string, buttons: AlertButton[] }

let show: ((request: AlertRequest | null) => void) | null = null

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    const request = { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] }
    if (show) show(request)
    else window.alert([title, message].filter(Boolean).join('\n\n'))
  },
}

export function AlertHost() {
  const theme = useTheme()
  const [request, setRequest] = useState<AlertRequest | null>(null)

  useEffect(() => {
    show = setRequest
    return () => { show = null }
  }, [])

  if (!request) return null

  const press = (button: AlertButton) => {
    setRequest(null)
    button.onPress?.()
  }
  const cancel = request.buttons.find((b) => b.style === 'cancel')

  return (
    <Pressable accessibilityRole="none" style={styles.backdrop} onPress={() => cancel && press(cancel)}>
      <Pressable accessibilityRole="alert" style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]} onPress={() => {}}>
        <Text style={[styles.title, { color: theme.text }]}>{request.title}</Text>
        {!!request.message && <Text style={[styles.message, { color: theme.textSecondary }]}>{request.message}</Text>}
        <View style={styles.buttons}>
          {request.buttons.map((button, i) => (
            <Pressable key={i} accessibilityRole="button" onPress={() => press(button)} style={styles.button}>
              <Text style={[styles.buttonText, {
                color: button.style === 'destructive' ? '#EF4444' : button.style === 'cancel' ? theme.textSecondary : '#3B82F6',
              }]}>
                {button.text ?? 'OK'}
              </Text>
            </Pressable>
          ))}
        </View>
      </Pressable>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  backdrop: { position: 'fixed' as any, top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 24 },
  card: { width: '100%', maxWidth: 340, borderRadius: 16, borderWidth: 1, padding: 20, gap: 8 },
  title: { fontSize: 17, fontWeight: '700' },
  message: { fontSize: 14, lineHeight: 20 },
  buttons: { marginTop: 8, gap: 4 },
  button: { paddingVertical: 10 },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
})
