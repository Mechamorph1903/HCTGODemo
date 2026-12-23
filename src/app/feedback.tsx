import { useState } from 'react'
import { View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator, KeyboardAvoidingView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useAuthContext } from '@/context/AuthContext'
import { useTransitData } from '@/context/TransitDataContext'
import { useTheme } from '@/hooks/use-theme'
import { useStatus } from '@/hooks/use-status'
import { routeLabel } from '@/utils/routeNames'
import { FEEDBACK_KINDS, MAX_FEEDBACK_LENGTH, sendFeedback } from '@/utils/feedback'

export default function FeedbackScreen() {
  const theme = useTheme()
  const status = useStatus()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { uid } = useAuthContext()
  const { routes: allRoutes } = useTransitData()
  //the routes on the page the rider came from, comma separated. missing when opened from settings
  const { routes: routesParam } = useLocalSearchParams<{ routes?: string }>()

  const [kind, setKind] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  //the route it is about, already chosen when they came from a page about one. a trip on two buses
  //starts with none, since only the rider knows which of them went wrong
  const [routeId, setRouteId] = useState<string | null>(() => routesParam && !routesParam.includes(',') ? routesParam : null)
  const [routesOpen, setRoutesOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  //the running routes, as on Home, and the one they came from even if it is not running
  const routeChoices = allRoutes.filter((r: any) => r.isActive !== false || r.id === routeId) as any[]
  const pickedRoute = routeChoices.find((r) => r.id === routeId)
  const canSend = message.trim().length > 0 && !busy

  const send = async () => {
    setError(null)
    //every rider is signed in quietly when the app opens, and the rules need that. with no
    //account yet the phone has not reached the internet since it was installed
    if (!uid) {
      setError('No connection yet. Check your signal and try again.')
      return
    }
    setBusy(true)
    try {
      await sendFeedback({ kind, message, routes: routeId ? [routeId] : [] })
      setSent(true)
    } catch (err: any) {
      console.error('failed to send feedback:', err)
      setError(err?.code === 'unavailable'
        ? 'No connection. Your message is still here, so check your signal and try again.'
        : 'That did not send. Your message is still here, so try again in a minute.')
    }
    setBusy(false)
  }

  const closeButton = (
    <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.closeBtn} hitSlop={12} accessibilityLabel="Close">
      <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={theme.textMuted} size={18} />
    </Pressable>
  )

  if (sent) {
    return (
      <View style={[styles.sentPage, { backgroundColor: theme.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }]}>
        {closeButton}
        <View style={styles.sentBody}>
          <SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} tintColor={status.successText} size={52} />
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text, marginTop: 16, textAlign: 'center' }]}>
            Thank you for submitting feedback
          </Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary, textAlign: 'center' }]}>
            It has gone to the HCT team.
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={[styles.submit, styles.done]}>
            <Text style={styles.submitText}>Done</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.background }}
      //android needs this too. the app draws edge to edge, so the screen no longer shrinks for the
      //keyboard by itself, and it covered the bottom of the form with no way to scroll to it
      behavior="padding"
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 24, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {closeButton}

        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Send feedback</Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          Report a problem or tell HCT what would make the bus better.
        </Text>

        <Text style={[styles.label, { color: theme.textSecondary }]}>What is it about?</Text>
        <View style={styles.chips}>
          {FEEDBACK_KINDS.map(({ id, label }) => {
            const selected = kind === id
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setKind(selected ? null : id)}
                style={[styles.chip, { borderColor: selected ? theme.text : theme.border, backgroundColor: selected ? theme.text : theme.background }]}
              >
                <Text style={[styles.chipText, { color: selected ? theme.background : theme.text }]}>{label}</Text>
              </Pressable>
            )
          })}
        </View>

        {/* left out until the routes have loaded, rather than a list with nothing in it */}
        {routeChoices.length > 0 && (
          <>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Route</Text>
            <View style={[styles.dropdown, { backgroundColor: theme.inputBackground }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Route, ${pickedRoute ? routeLabel(pickedRoute) : 'none chosen'}`}
                accessibilityState={{ expanded: routesOpen }}
                onPress={() => setRoutesOpen((open) => !open)}
                style={styles.option}
              >
                {pickedRoute && <View style={[styles.dot, { backgroundColor: pickedRoute.color }]} />}
                <Text style={[styles.optionText, { color: pickedRoute ? theme.text : theme.textMuted }]}>
                  {pickedRoute ? routeLabel(pickedRoute) : 'Choose a route'}
                </Text>
                <SymbolView
                  name={{ ios: routesOpen ? 'chevron.up' : 'chevron.down', android: routesOpen ? 'expand_less' : 'expand_more' }}
                  tintColor={theme.textMuted}
                  size={16}
                />
              </Pressable>
              {/* "No route" is how a choice is taken back, for feedback about the app or a driver */}
              {routesOpen && [null, ...routeChoices].map((r) => {
                const selected = (r?.id ?? null) === (pickedRoute?.id ?? null)
                return (
                  <Pressable
                    key={r?.id ?? 'none'}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => { setRouteId(r?.id ?? null); setRoutesOpen(false) }}
                    style={[styles.option, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
                  >
                    {r && <View style={[styles.dot, { backgroundColor: r.color }]} />}
                    <Text style={[styles.optionText, { color: theme.text }]}>{r ? routeLabel(r) : 'No route'}</Text>
                    {selected && <SymbolView name={{ ios: 'checkmark', android: 'check' }} tintColor={theme.text} size={16} />}
                  </Pressable>
                )
              })}
            </View>
          </>
        )}

        <Text style={[styles.label, { color: theme.textSecondary }]}>Your message</Text>
        <TextInput
          accessibilityLabel="Your message"
          value={message}
          onChangeText={setMessage}
          multiline
          maxLength={MAX_FEEDBACK_LENGTH}
          placeholder="What happened, and where and when if you know"
          placeholderTextColor={theme.textMuted}
          style={[styles.input, { backgroundColor: theme.inputBackground, color: theme.text }]}
        />
        {/* only once the end is near, so a short message is not counted at */}
        {message.length > MAX_FEEDBACK_LENGTH - 200 && (
          <Text style={[styles.count, { color: theme.textMuted }]}>{MAX_FEEDBACK_LENGTH - message.length} characters left</Text>
        )}

        {error && (
          <View style={[styles.errorBox, { backgroundColor: status.dangerBg, borderColor: status.dangerBorder }]}>
            <Text style={[styles.errorText, { color: status.dangerText }]}>{error}</Text>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend }}
          onPress={send}
          disabled={!canSend}
          style={[styles.submit, !canSend && { backgroundColor: theme.backgroundSelected }]}
        >
          {busy
            ? <ActivityIndicator color={theme.textMuted} />
            : <Text style={[styles.submitText, !canSend && { color: theme.textMuted }]}>Send feedback</Text>}
        </Pressable>

        <Text style={[styles.note, { color: theme.textMuted }]}>
          Your name and account are not sent, so HCT cannot reply. If you need an answer, call or
          email HCT from Settings. In an emergency, call 911.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  closeBtn: { alignSelf: 'flex-end', padding: 8, marginBottom: 4 },
  title: { fontSize: 26, fontWeight: '900', letterSpacing: -0.4, marginBottom: 8 },
  subtitle: { fontSize: 14.5, lineHeight: 21, marginBottom: 22 },
  label: { fontSize: 13, fontWeight: '500', marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 14, fontWeight: '600' },
  dropdown: { borderRadius: 14, marginBottom: 20, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  optionText: { flex: 1, fontSize: 16 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  input: { minHeight: 140, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 13, borderRadius: 14, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
  count: { fontSize: 12, marginTop: 6, textAlign: 'right' },
  errorBox: { padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 14 },
  errorText: { fontSize: 13.5, fontWeight: '500' },
  submit: { marginTop: 18, paddingVertical: 15, borderRadius: 999, backgroundColor: '#2563EB', alignItems: 'center' },
  submitText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  note: { fontSize: 12.5, lineHeight: 18.5, marginTop: 18 },
  sentPage: { flex: 1, paddingHorizontal: 24 },
  sentBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  done: { alignSelf: 'stretch', marginTop: 8 },
})
