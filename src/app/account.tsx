import { useState, useEffect } from 'react'
import { View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator, KeyboardAvoidingView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { sendPasswordResetEmail } from 'firebase/auth'
import { auth } from '@/data/firebase'
import { useAuthContext } from '@/context/AuthContext'
import { useDebounce } from '@/hooks/debounce'
import { useTheme } from '@/hooks/use-theme'
import { useStatus } from '@/hooks/use-status'
import { cleanText, cleanUsername, MAX_EMAIL_LENGTH, MAX_NAME_LENGTH, MAX_USERNAME_LENGTH } from '@/utils/cleanText'

const MIN_USERNAME_LENGTH = 5
const MIN_PASSWORD_LENGTH = 6
const MAX_SUGGESTION_ATTEMPTS = 10

type Mode = 'signin' | 'signup'

export default function AccountScreen() {
  const theme = useTheme()
  const status = useStatus()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { isUsernameTaken, signUp, signIn } = useAuthContext()

  const [mode, setMode] = useState<Mode>('signup')
  const [fName, setFName] = useState('')
  const [lName, setLName] = useState('')
  const [uName, setUName] = useState('')
  const [emailField, setEmailField] = useState('')
  const [password, setPassword] = useState('')
  const [usernameTouched, setUsernameTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  //the answer to "forgot password?" - shown under the password field, apart from sign-in errors
  const [resetNote, setResetNote] = useState<{ ok: boolean, text: string } | null>(null)
  const [resetSending, setResetSending] = useState(false)

  const debouncedFName = useDebounce(fName, 400)
  const debouncedLName = useDebounce(lName, 400)

  //suggest a username from the name they typed, unless they've started editing it themselves
  useEffect(() => {
    if (mode !== 'signup') return
    if (!debouncedFName.trim() || !debouncedLName.trim() || usernameTouched) return

    const suggest = async () => {
      const first = debouncedFName.trim().toLowerCase()
      const last = debouncedLName.trim().toLowerCase()

      let base = cleanUsername(first[0] + last)
      let chars = 1
      while (base.length < MIN_USERNAME_LENGTH && chars < first.length) {
        chars++
        base = cleanUsername(first.slice(0, chars) + last)
      }
      while (base.length < MIN_USERNAME_LENGTH) base += '0'
      //room for the three digits added below
      base = base.slice(0, MAX_USERNAME_LENGTH - 3)

      let candidate: string
      let attempts = 0
      try {
        do {
          candidate = `${base}${Math.floor(Math.random() * 900) + 100}`
          attempts++
        } while (await isUsernameTaken(candidate) && attempts < MAX_SUGGESTION_ATTEMPTS)
      } catch {
        candidate = `${base}${Math.floor(Math.random() * 900) + 100}`
      }

      setUName(candidate!)
    }
    suggest()
  }, [debouncedFName, debouncedLName, mode])

  const emailLooksValid = /\S+@\S+\.\S+/.test(emailField.trim())
  const canSubmit = mode === 'signin'
    ? emailLooksValid && password.length >= MIN_PASSWORD_LENGTH
    : emailLooksValid && password.length >= MIN_PASSWORD_LENGTH && uName.trim().length >= MIN_USERNAME_LENGTH

  //firebase error codes are not sentences. say what went wrong and what to do about it
  const readableError = (err: any) => {
    switch (err?.code) {
      case 'auth/email-already-in-use':
        return 'That email already has an account. Try signing in instead.'
      case 'auth/invalid-email':
        return "That email doesn't look right."
      case 'auth/weak-password':
        return 'Pick a password of at least 6 characters.'
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Email or password is incorrect.'
      case 'auth/too-many-requests':
        return 'Too many attempts. Wait a minute and try again.'
      case 'auth/network-request-failed':
        return 'No connection. Check your signal and try again.'
      default:
        return err?.message || 'Something went wrong. Try again.'
    }
  }

  //firebase sends its own reset email, so no server is involved. the success message is the
  //same whether or not the address has an account, so this cannot be used to find out who
  //has signed up
  const handleForgotPassword = async () => {
    setError(null)
    if (!emailLooksValid) {
      setResetNote({ ok: false, text: 'Enter your email above first, then tap Forgot password.' })
      return
    }
    setResetSending(true)
    try {
      await sendPasswordResetEmail(auth, emailField.trim())
      setResetNote({ ok: true, text: `If ${emailField.trim()} has an account, a reset link is on its way. Check spam if it doesn't show up.` })
    } catch (err: any) {
      setResetNote(err?.code === 'auth/user-not-found'
        ? { ok: true, text: `If ${emailField.trim()} has an account, a reset link is on its way. Check spam if it doesn't show up.` }
        : { ok: false, text: readableError(err) })
    }
    setResetSending(false)
  }

  const handleSubmit = async () => {
    setError(null)
    setBusy(true)
    try {
      if (mode === 'signin') {
        await signIn({ email: emailField.trim(), password })
      } else {
        await signUp({
          email: emailField.trim(),
          password,
          firstName: fName.trim(),
          lastName: lName.trim(),
          userName: uName.trim(),
        })
      }
      router.back()
    } catch (err: any) {
      setError(readableError(err))
    }
    setBusy(false)
  }

  const inputStyle = [styles.input, { backgroundColor: theme.inputBackground, color: theme.text }]

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.background }}
      //android needs this too. the app draws edge to edge, so the screen no longer shrinks for the
      //keyboard by itself, and it covered the bottom of the form with no way to scroll to it
      behavior="padding"
    >
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.closeBtn} hitSlop={12} accessibilityLabel="Close">
          <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={theme.textMuted} size={18} />
        </Pressable>

        <View style={[styles.badge, { backgroundColor: theme.backgroundElement }]}>
          <SymbolView name={{ ios: 'person.fill', android: 'person' }} tintColor="#3B82F6" size={22} />
        </View>

        <Text style={[styles.title, { color: theme.text }]}>
          {mode === 'signin' ? 'Welcome back' : 'Save your favourites'}
        </Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          {mode === 'signin'
            ? 'Sign in to pick up your saved routes on this device.'
            : 'Optional — the app works fully without an account. Signing up just means your favourites follow you to a new phone.'}
        </Text>

        {/* Mode switch */}
        <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>
          {(['signup', 'signin'] as Mode[]).map(m => (
            <Pressable
              accessibilityRole="button"
              key={m}
              onPress={() => { setMode(m); setError(null); setResetNote(null) }}
              accessibilityState={{ selected: mode === m }}
              style={[styles.segmentItem, mode === m && { backgroundColor: theme.background }]}
            >
              <Text style={{
                fontSize: 13,
                fontWeight: '700',
                color: mode === m ? theme.text : theme.textMuted,
              }}>
                {m === 'signup' ? 'Create account' : 'Sign in'}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.form}>
          {mode === 'signup' && (
            <>
              <View style={styles.row}>
                <View style={styles.half}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>First name</Text>
                  <TextInput
                    accessibilityLabel="First name"
                    value={fName}
                    onChangeText={(t) => setFName(cleanText(t))}
                    maxLength={MAX_NAME_LENGTH}
                    placeholder="Optional"
                    placeholderTextColor={theme.textMuted}
                    style={inputStyle}
                  />
                </View>
                <View style={styles.half}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>Last name</Text>
                  <TextInput
                    accessibilityLabel="Last name"
                    value={lName}
                    onChangeText={(t) => setLName(cleanText(t))}
                    maxLength={MAX_NAME_LENGTH}
                    placeholder="Optional"
                    placeholderTextColor={theme.textMuted}
                    style={inputStyle}
                  />
                </View>
              </View>

              <View>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Username</Text>
                <TextInput
                  accessibilityLabel="Username"
                  value={uName}
                  onChangeText={(t) => { setUName(cleanUsername(t)); setUsernameTouched(true) }}
                  maxLength={MAX_USERNAME_LENGTH}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="At least 5 characters"
                  placeholderTextColor={theme.textMuted}
                  style={inputStyle}
                />
              </View>
            </>
          )}

          <View>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Email</Text>
            <TextInput
              accessibilityLabel="Email"
              value={emailField}
              onChangeText={(t) => { setEmailField(cleanText(t)); setResetNote(null) }}
              maxLength={MAX_EMAIL_LENGTH}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="you@example.com"
              placeholderTextColor={theme.textMuted}
              style={inputStyle}
            />
          </View>

          <View>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Password</Text>
            <TextInput
              accessibilityLabel="Password"
              value={password}
              //not cleaned: a password may hold any character, and nobody is ever shown it
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="At least 6 characters"
              placeholderTextColor={theme.textMuted}
              style={inputStyle}
            />
            {mode === 'signin' && (
              <Pressable accessibilityRole="button" onPress={handleForgotPassword} disabled={resetSending} hitSlop={8} style={styles.forgot}>
                <Text style={[styles.forgotText, { color: theme.textSecondary }]}>
                  {resetSending ? 'Sending...' : 'Forgot password?'}
                </Text>
              </Pressable>
            )}
            {mode === 'signin' && resetNote && (
              <Text style={[styles.resetNote, { color: resetNote.ok ? theme.textSecondary : status.dangerText }]}>
                {resetNote.text}
              </Text>
            )}
          </View>

          {error && (
            <View style={[styles.errorBox, { backgroundColor: status.dangerBg, borderColor: status.dangerBorder }]}>
              <Text style={[styles.errorText, { color: status.dangerText }]}>{error}</Text>
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={handleSubmit}
            disabled={!canSubmit || busy}
            style={[styles.submit, (!canSubmit || busy) && { backgroundColor: theme.backgroundSelected }]}
          >
            {busy
              ? <ActivityIndicator color="#fff" />
              : <Text style={[styles.submitText, (!canSubmit) && { color: theme.textMuted }]}>
                  {mode === 'signin' ? 'Sign in' : 'Create account'}
                </Text>
            }
          </Pressable>
        </View>

        {/* What we do with any of this. said plainly, because "trust us" is not an answer */}
        <View style={[styles.privacy, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
          <View style={styles.privacyHead}>
            <SymbolView name={{ ios: 'lock.fill', android: 'lock' }} tintColor={theme.textMuted} size={13} />
            <Text style={[styles.privacyTitle, { color: theme.text }]}>What we do with this</Text>
          </View>
          <Text style={[styles.privacyBody, { color: theme.textSecondary }]}>
            Your details stay with Hattiesburg City Transit and are never sold or shared with
            anyone else. Your email is only used to get you back into your account if you forget your password.
          </Text>
          <Text style={[styles.privacyBody, { color: theme.textSecondary }]}>
            Your location is only ever used on your own phone to show where you are and to track
            a trip while it is running. It is never uploaded or stored.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 24 },
  closeBtn: { alignSelf: 'flex-end', padding: 8, marginBottom: 4 },
  badge: { height: 52, width: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  title: { fontSize: 26, fontWeight: '900', letterSpacing: -0.4, marginBottom: 8 },
  subtitle: { fontSize: 14.5, lineHeight: 21, marginBottom: 22 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4, marginBottom: 22 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9 },
  form: { gap: 16 },
  row: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  label: { fontSize: 13, fontWeight: '500', marginBottom: 6 },
  input: { paddingHorizontal: 16, paddingVertical: 13, borderRadius: 14, fontSize: 16 },
  forgot: { alignSelf: 'flex-end', marginTop: 8 },
  forgotText: { fontSize: 13, fontWeight: '600' },
  resetNote: { fontSize: 12.5, lineHeight: 18, marginTop: 6 },
  errorBox: { padding: 12, borderRadius: 12, borderWidth: 1 },
  errorText: { fontSize: 13.5, fontWeight: '500' },
  submit: { marginTop: 4, paddingVertical: 15, borderRadius: 999, backgroundColor: '#2563EB', alignItems: 'center' },
  submitText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  privacy: { marginTop: 28, padding: 16, borderRadius: 16, borderWidth: 1, gap: 10 },
  privacyHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  privacyTitle: { fontSize: 13, fontWeight: '700' },
  privacyBody: { fontSize: 12.5, lineHeight: 18.5 },
})
