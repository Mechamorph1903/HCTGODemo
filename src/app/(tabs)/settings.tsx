import { useCallback, useState } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect, useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useAuthContext } from '@/context/AuthContext'
import { useTransitData } from '@/context/TransitDataContext'
import { useTheme } from '@/hooks/use-theme'
import { useStatus } from '@/hooks/use-status'
import { routesServingStop } from '@/utils/stopRoutes'
import * as Updates from 'expo-updates'
import Constants from 'expo-constants'
import { saveRecentDestinations } from '@/utils/recentDestinations'
import { loadSavedPlaces, saveSavedPlaces, SAVED_KINDS, SAVED_LABELS } from '@/utils/savedPlaces'
import { routeLabel } from '@/utils/routeNames'
import { useThemeContext } from '@/context/ThemeContext'
import { useContact } from '@/hooks/useContact'
import { ContactRows, LinkRows } from '@/components/ContactDetails'

export default function SettingsPage() {
  const theme = useTheme()
  //HCT's phone, email, address and links, as set on the dashboard's Info page
  const contact = useContact()
  //the danger surfaces were hardcoded light-mode pastels - a cream panel with brown text sat on
  //a black screen. these have a dark set
  const status = useStatus()
  const insets = useSafeAreaInsets()
  const { routes, allStops, loading } = useTransitData()
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { profile, profileLoading, toggleFavorite, deleteProfile, isAnonymous, email, signOutRider } = useAuthContext()
  const { preference, setTheme: setThemeChoice } = useThemeContext()
  const router = useRouter()
  //home and work, read from the phone each time settings comes into view, so one just set or
  //changed in the search sheet shows here when it closes
  const [savedPlaces, setSavedPlaces] = useState<{ home: any, work: any }>({ home: null, work: null })
  useFocusEffect(useCallback(() => {
    loadSavedPlaces().then(setSavedPlaces)
  }, []))

  //the same sheet the trip planner opens, in its choosing mode
  const changeSaved = (kind: 'home' | 'work') => {
    router.push({ pathname: '/search', params: { setPlace: kind } })
  }

  //asked first, since a long-held address is a nuisance to find again
  const removeSaved = (kind: 'home' | 'work') => {
    const label = SAVED_LABELS[kind]
    Alert.alert(`Remove ${label.toLowerCase()}?`, 'You can set it again at any time.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive', onPress: () => {
          const next = { ...savedPlaces, [kind]: null }
          setSavedPlaces(next)
          saveSavedPlaces(next)
        },
      },
    ])
  }

  //a rider who never registered still has a name to show — "Rider" — so nothing renders blank
  //"Loading…" rather than "Rider" while an account's profile is on its way - otherwise signing in
  //showed the anonymous default for a moment, as if it had not worked
  const displayName = profileLoading && !profile
    ? 'Loading…'
    : [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || 'Rider'
  const initials = ((profile?.firstName?.[0] ?? '') + (profile?.lastName?.[0] ?? '')).toUpperCase() || 'R'

  //special routes are temporary - an event shuttle runs for a weekend and is then switched
  //off - so favouriting one leaves a rider with a permanent favourite for a bus that will never
  //run again. deactivated routes are out for the same reason
  const favouritableRoutes = routes.filter((r: any) => !r.isSpecial && r.isActive !== false)

  //Which bundle is actually running. An over-the-air update is downloaded on one launch and
  //applied on the next, so "did my fix reach the phone" is otherwise unanswerable from the
  //device - which is exactly the question being asked whenever something looks unfixed.
  const { currentlyRunning } = Updates.useUpdates()
  const appVersion = Constants.expoConfig?.version ?? '1.0.0'
  const runningLabel = !Updates.isEnabled
    ? 'Development build'
    : currentlyRunning.isEmbeddedLaunch
      ? 'As shipped in this build'
      : currentlyRunning.createdAt
        ? `Updated ${currentlyRunning.createdAt.toLocaleDateString()} ${currentlyRunning.createdAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : 'Updated'

  const handleSignOut = async () => {
    try {
      await signOutRider()
    } catch (err) {
      console.error("Failed to sign out:", err)
    }
  }

  //an anonymous rider has no account to delete, but they do have saved data: favourites and a
  //name on their profile document, and recent destinations on the phone. clearing that is worth
  //offering - calling it "Delete Account" was not, since they never made one. deleting the
  //anonymous login signs them straight back in as a new one, which is what makes this a reset
  const isReset = isAnonymous
  const dangerTitle = isReset ? 'Clear saved data' : 'Delete Account'
  const dangerBody = isReset
    ? 'This clears your favourite routes, your name, your home and work, and your recent destinations on this phone.'
    : "Are you sure? This can't be undone."

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteProfile()
      //recents live on the phone, not in the profile, so they survive everything else
      await saveRecentDestinations([])
      //home and work go with everything else this phone was keeping
      await saveSavedPlaces({ home: null, work: null })
      setSavedPlaces({ home: null, work: null })
      setShowDeleteConfirm(false)
    } catch (err) {
      console.error("Failed to delete account:", err)
    }
    setDeleting(false)
  }

  if (loading) {
    return (
      <View style={[styles.loadingWrap, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color="#3B82F6" style={{ marginTop: 40 }} />
      </View>
    )
  }

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.background }]} contentContainerStyle={{ paddingBottom: 24 }}>
      {/* Profile Header */}
      <View style={[styles.profileHeader, { borderBottomColor: theme.border, paddingTop: insets.top + 16 }]}>
        <View style={[styles.avatar, { backgroundColor: theme.backgroundElement }]}>
          <Text style={[styles.avatarText, { color: theme.textSecondary }]}>
            {initials}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.profileName, { color: theme.text }]}>
            {displayName}
          </Text>
          {/* an anonymous rider has no handle to show, so say what the account is instead of
              rendering a bare "@" with nothing after it */}
          <Text style={[styles.profileUsername, { color: theme.textMuted }]}>
            {profile?.userName ? `@${profile.userName}` : 'Not signed in'}
          </Text>
        </View>
      </View>

      {/* Account — registering is optional, so this is an offer rather than a requirement */}
      <View style={styles.accountBlock}>
        {isAnonymous ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/account' as any)}
              style={styles.signInBtn}
            >
              <SymbolView name={{ ios: 'person.badge.plus', android: 'person_add' }} tintColor="#fff" size={17} />
              <Text style={styles.signInText}>Sign in or create an account</Text>
            </Pressable>
            <Text style={[styles.accountHint, { color: theme.textMuted }]}>
              Optional. Everything works without one — an account just carries your favourite
              stops over to a new phone.
            </Text>
          </>
        ) : (
          <>
            <Text style={[styles.accountEmail, { color: theme.textSecondary }]}>
              Signed in as {email}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={handleSignOut}
              style={[styles.signOutBtn, { borderColor: theme.border }]}
            >
              <Text style={[styles.signOutText, { color: theme.text }]}>Sign out</Text>
            </Pressable>
          </>
        )}
      </View>

      <View style={styles.sections}>
        {/* Favourite Routes */}
        {/* Favorite Stops */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Favourite stops</Text>
          {/* Its own scroller, capped in height. A long list of saved stops used to push
              Appearance, About and the account controls off the bottom of the page, so the rest
              of settings became a scroll away. nestedScrollEnabled is what lets this scroll
              inside the page's own ScrollView on Android - iOS does it without asking */}
          <ScrollView
            style={{ maxHeight: FAVOURITES_MAX_HEIGHT }}
            nestedScrollEnabled
            showsVerticalScrollIndicator
            contentContainerStyle={{ gap: 12, paddingBottom: 4 }}
          >
            {!profile?.favoriteStops?.length && (
              <Text style={[styles.emptyNote, { color: theme.textMuted }]}>No stops saved yet. Tap a stop on the map and star it.</Text>
            )}
            {profile?.favoriteStops?.map((stopId: string) => {
              const stop = allStops.find((s: any) => s.id === stopId)
              if (!stop) return null
              
              //every route that calls here, not just the one this document belongs to - a pole
              //served by Blue and Green is two stop documents, and a rider standing at it does
              //not care which of them we happened to save
              const serving = routesServingStop(stop, allStops, routes)

              return (
                <View key={stopId}>
                  <View style={styles.stopRow}>
                    <View style={styles.stopBody}>
                      <Text style={[styles.stopName, { color: theme.text }]} numberOfLines={2}>{stop.name}</Text>
                      <Text style={[styles.stopRoute, { color: theme.textMuted }]} numberOfLines={1}>
                        {serving.length ? serving.map((r: any) => r.name).join(' · ') : 'No route serves this stop'}
                      </Text>
                    </View>

                    <Pressable accessibilityRole="button" onPress={() => toggleFavorite(stopId)} hitSlop={10} style={styles.stopStar} accessibilityLabel={`Remove from favourites, ${stop.name}`}>
                      <SymbolView name={{ ios: 'star.fill', android: 'star' }} tintColor="#FACC15" size={20} />
                    </Pressable>
                  </View>

                  {/* the routes that call here, as the rule under the row: a bar in as many
                      parts as there are routes. underneath rather than down the side because a
                      vertical band gets thinner with every route added, while a horizontal one
                      only gets shorter - and it reads as the hairline the rest of the app uses
                      to separate rows, rather than as a card edge that needs rounding */}
                  <View style={styles.stopRule}>
                    {(serving.length ? serving : [{ id: 'none', color: theme.border }]).map((r: any) => (
                      <View key={r.id} style={{ flex: 1, backgroundColor: r.color }} />
                    ))}
                  </View>
                </View>
              )
            })}
          </ScrollView>
        </View>

        {/* Home and work. the trip planner changes them with a long press, which nobody finds on their
            own - so here they are plainly, with buttons that say what they do */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Home and work</Text>
          <Text style={[styles.rowSub, { color: theme.textMuted, marginBottom: 4 }]}>
            Saved on this phone for one-tap trips. Never sent to HCT or stored with your account.
          </Text>
          {SAVED_KINDS.map((kind: any) => {
            const place = savedPlaces[kind as 'home' | 'work']
            const label = SAVED_LABELS[kind as 'home' | 'work']
            return (
              <View key={kind} style={[styles.flatRow, { borderBottomColor: theme.border }]}>
                <SymbolView
                  name={kind === 'home' ? { ios: 'house.fill', android: 'home' } : { ios: 'briefcase.fill', android: 'work' }}
                  tintColor={place ? theme.text : theme.textMuted}
                  size={18}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>{label}</Text>
                  <Text numberOfLines={2} style={[styles.rowSub, { color: theme.textMuted }]}>
                    {place ? (place.address || place.name) : 'Not set'}
                  </Text>
                </View>
                {place ? (
                  <View style={styles.savedActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Change ${label.toLowerCase()}`}
                      onPress={() => changeSaved(kind)}
                      hitSlop={8}
                      style={[styles.savedButton, { borderColor: theme.border }]}
                    >
                      <Text style={[styles.savedButtonText, { color: theme.text }]}>Change</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${label.toLowerCase()}`}
                      onPress={() => removeSaved(kind)}
                      hitSlop={8}
                      style={[styles.savedButton, { borderColor: status.dangerBorder }]}
                    >
                      <Text style={[styles.savedButtonText, { color: status.dangerText }]}>Remove</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Set ${label.toLowerCase()}`}
                    onPress={() => changeSaved(kind)}
                    hitSlop={8}
                    style={[styles.savedButton, { borderColor: theme.border }]}
                  >
                    <Text style={[styles.savedButtonText, { color: theme.text }]}>Set</Text>
                  </Pressable>
                )}
              </View>
            )
          })}
        </View>

        {/* Preferences — theme picker */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Appearance</Text>
          <View>
            <View style={[styles.themeRow, { backgroundColor: theme.backgroundSelected }]}>
              {(['system', 'light', 'dark'] as const).map(option => (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: preference === option }}
                  key={option}
                  onPress={() => setThemeChoice(option)}
                  style={[
                    styles.themePill,
                    preference === option && { backgroundColor: theme.background },
                  ]}
                >
                  <Text style={[
                    styles.themePillText,
                    { color: preference === option ? theme.text : theme.textSecondary }
                  ]}>
                    {option.charAt(0).toUpperCase() + option.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>

        {/* Contact - the same details as the info page, set on the dashboard */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Contact HCT</Text>
          <ContactRows contact={contact} />
          <LinkRows contact={contact} />
        </View>

        {/* Feedback */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Feedback</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/feedback' as any)}
            style={[styles.flatRow, { borderBottomColor: theme.border }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Send feedback</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>Report a problem or share an idea with HCT</Text>
            </View>
            <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} tintColor={theme.textMuted} size={18} />
          </Pressable>
        </View>

        {/* About */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>About</Text>
          
          {/* New Attributions Button */}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/attributions' as any)}
            style={[styles.flatRow, { borderBottomColor: theme.border }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Data attributions</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>Where the map and place data comes from</Text>
            </View>
            <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} tintColor={theme.textMuted} size={18} />
          </Pressable>

          <View style={[styles.flatRow, { borderBottomColor: theme.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>HCTGo {appVersion}</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>{runningLabel}</Text>
            </View>
          </View>
        </View>

        {/* Danger Zone */}
        <View>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>{isReset ? 'Saved data' : 'Account'}</Text>
          {!showDeleteConfirm ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowDeleteConfirm(true)}
              style={[styles.deleteButton, { backgroundColor: status.dangerBg, borderColor: status.dangerBorder }]}
            >
              <SymbolView name={{ ios: 'trash.fill', android: 'delete' }} tintColor={status.dangerText} size={16} />
              <Text style={[styles.deleteText, { color: status.dangerText }]}>{dangerTitle}</Text>
            </Pressable>
          ) : (
            <View style={[styles.deleteConfirm, { backgroundColor: status.dangerBg, borderColor: status.dangerBorder }]}>
              <Text style={[styles.deleteConfirmText, { color: status.dangerText }]}>{dangerBody}</Text>
              <View style={styles.deleteActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowDeleteConfirm(false)}
                  disabled={deleting}
                  style={[styles.cancelBtn, { borderColor: theme.border, backgroundColor: theme.background }, deleting && { opacity: 0.5 }]}
                >
                  <Text style={[styles.cancelText, { color: theme.text }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={handleDelete}
                  disabled={deleting}
                  style={[styles.confirmDeleteBtn, deleting && { opacity: 0.5 }]}
                >
                  <Text style={styles.confirmDeleteText}>
                    {deleting ? (isReset ? 'Clearing...' : 'Deleting...') : (isReset ? 'Clear' : 'Delete')}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  )
}

//roughly four rows. tall enough that the list reads as a list, short enough that the rest of
//settings is still on the screen behind it
const FAVOURITES_MAX_HEIGHT = 280

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingWrap: { flex: 1, padding: 24 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 24, borderBottomWidth: 1 },
  avatar: { height: 56, width: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 22, fontWeight: 'bold' },
  accountBlock: { paddingHorizontal: 24, paddingTop: 20, gap: 10 },
  signInBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingVertical: 13, borderRadius: 999, backgroundColor: '#2563EB' },
  signInText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  accountHint: { fontSize: 12.5, lineHeight: 18, textAlign: 'center', paddingHorizontal: 8 },
  accountEmail: { fontSize: 13.5, fontWeight: '500' },
  signOutBtn: { paddingVertical: 12, borderRadius: 999, borderWidth: 1, alignItems: 'center' },
  signOutText: { fontWeight: '600', fontSize: 14.5 },
  profileName: { fontWeight: '600', fontSize: 18 },
  profileUsername: { fontSize: 14 },
  sections: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 28 },
  //the rest of the app leads a section with a large plain title rather than a small uppercase
  //label, and lists things as flat rows separated by a hairline rather than as bordered cards
  sectionTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.3, marginBottom: 6 },
  emptyNote: { fontSize: 14, lineHeight: 20, paddingVertical: 10 },
  stopRow: { flexDirection: 'row', alignItems: 'center' },
  stopBody: { flex: 1, paddingVertical: 10, paddingRight: 8 },
  stopStar: { justifyContent: 'center', paddingLeft: 14, paddingVertical: 10 },
  //one bar, split between however many routes call at the stop
  stopRule: { flexDirection: 'row', height: 3, borderRadius: 1.5, overflow: 'hidden' },
  stopName: { fontSize: 17, fontWeight: '600' },
  stopRoute: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  flatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowSub: { fontSize: 12.5, marginTop: 2 },
  savedActions: { flexDirection: 'row', gap: 8 },
  //big enough to hit without aiming, with a border so they read as buttons rather than words
  savedButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, minHeight: 36, justifyContent: 'center' },
  savedButtonText: { fontSize: 14, fontWeight: '600' },
  themeRow: { flexDirection: 'row', borderRadius: 999, padding: 4 },
  themePill: { flex: 1, paddingVertical: 6, borderRadius: 999, alignItems: 'center' },
  themePillText: { fontSize: 12, fontWeight: '500' },
  deleteButton: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1 },
  deleteText: { fontSize: 14, fontWeight: '500' },
  deleteConfirm: { padding: 16, borderRadius: 12, borderWidth: 1 },
  deleteConfirmText: { fontSize: 14, fontWeight: '500', marginBottom: 12, lineHeight: 20 },
  deleteActions: { flexDirection: 'row', gap: 12 },
  cancelBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, borderWidth: 1, alignItems: 'center' },
  cancelText: { fontSize: 14, fontWeight: '500' },
  confirmDeleteBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, backgroundColor: '#EF4444', alignItems: 'center' },
  confirmDeleteText: { color: '#fff', fontSize: 14, fontWeight: '500' },
})
