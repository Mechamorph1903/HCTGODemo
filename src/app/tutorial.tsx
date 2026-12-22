import { useEffect, useRef, useState } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet, AccessibilityInfo } from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'

// One sheet for every tutorial in the app, rather than one per screen.
//
// Each screen's tutorial button (the book) opens this and names a topic, and the sheet scrolls to it. That way there is
// a single place to write help, a single place to keep it true when a screen changes, and a
// rider who came in asking about the trip planner can still scroll down and find the rest.
//
// Registered in _layout.tsx with presentation: 'modal' and animation: 'slide_from_bottom', the
// same as the account screen, so it slides up and can be dragged away.

type Topic = {
  id: string
  title: string
  summary: string
  steps: string[]
}

// Each topic can have a short screen recording, kept in Firebase Storage rather than in the app.
// A few seconds of recording is a few megabytes, and bundling five would roughly double the app
// download for help most riders open once. expo-image keeps what it fetches on the phone, so a
// clip costs one download per rider, ever.
//
// A clip is found by its name: tutorials/<topic id>.webp, or .gif, in the Storage bucket - so
// tutorials/trip.webp goes with the trip topic. Uploading one is all it takes; no code changes and
// no app update. The tutorials folder is readable by anyone (see storage.rules in the admin repo),
// which is what lets a plain URL load it without a sign-in token.
const CLIP_TYPES = ['webp', 'gif']
const BUCKET = process.env.EXPO_PUBLIC_STORAGE_BUCKET

const clipUrl = (topic: string, type: string) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`tutorials/${topic}.${type}`)}?alt=media`

// which topics have a clip, worked out once per app launch. a HEAD request asks whether the file
// exists without downloading it. kept outside the screen so reopening help asks nothing again; a
// clip uploaded while the app is open shows up the next time it is opened
let knownClips: Record<string, string | null> | null = null

const findClips = async (): Promise<Record<string, string | null>> => {
  if (knownClips) return knownClips
  const found: Record<string, string | null> = {}
  await Promise.all(TOPICS.map(async (t) => {
    found[t.id] = null
    for (const type of CLIP_TYPES) {
      try {
        const res = await fetch(clipUrl(t.id, type), { method: 'HEAD' })
        if (res.ok) {
          //the phone keeps a clip by its address, and a re-uploaded clip keeps the same one - so a
          //rider who saw the old version would go on seeing it. Storage gives every upload its own
          //fingerprint, and putting it in the address makes a replaced clip download fresh
          const version = res.headers.get('etag')?.replace(/"/g, '')
          found[t.id] = version ? `${clipUrl(t.id, type)}&v=${encodeURIComponent(version)}` : clipUrl(t.id, type)
          return
        }
      } catch {
        //no signal: no clip this time, and the help text still works
      }
    }
  }))
  knownClips = found
  return found
}
const TOPICS: Topic[] = [
  {
    id: 'home',
    title: 'The map and your favourites',
    summary: 'Where the buses are right now, the stops you keep an eye on, and the stops near any address.',
    steps: [
      'Dots on the map are real buses, moved every few seconds while the service is running.',
      'Tap a route pill above the map to show only that route.',
      'Tap any stop to see which routes call there, then tap the star to save it.',
      'Saved stops appear under the map with how far away the next bus on each route is, worked out from where the bus really is. Tap a route to open it.',
      'If a bus’s tracker is down or not reporting, the time comes from the timetable instead, so it will not show a late bus as late.',
      'To find stops near somewhere else, tap the magnifying glass next to Favorite Stops and type an address. Tap a stop in the list to jump to it on the map.',
    ],
  },
  {
    id: 'trip',
    title: 'Planning a trip',
    summary: 'Tell it where you are going and it works out which bus to take.',
    steps: [
      'Type where you are going. Leave the top box alone to start from where you are.',
      'Tap Set home or Set work under the map to save them for one-tap trips. Press and hold one to change or remove it, or do it in Settings under Home and work.',
      'Pick a departure time if you are planning ahead, otherwise it uses now.',
      'Each option shows the buses, the walk at each end, and when you would arrive.',
      'Open an option for step-by-step walking directions.',
      'Start the trip and the app follows along, telling you when to get off.',
      'Your phone buzzes when your bus is about 5 minutes away, and again at 2, even while you are still walking to the stop.',
      'Rather catch the bus at a different stop? While walking, open Catch it somewhere else on the trip card, or tap a stop on the map, and pick Catch it here. It is the same bus, so the rest of your trip stays the same.',
      'Walk up to a different stop the bus calls at and the app offers to catch it there instead.',
      'Already at the stop, or already on the bus? Tap I\'m at the stop or I\'m already on the bus to skip the walk. Back to walking undoes it.',
    ],
  },
  {
    id: 'routes',
    title: 'Routes and timetables',
    summary: 'Every route, every stop, and when the bus is due.',
    steps: [
      'Open a route to see its full stop list in order.',
      'Tap the + next to a stop to see its times for the rest of the day.',
      'Tap a stop\'s name to see a photo of it, so you know what to look for when you get there. A small picture icon by the name means there is one; tap the photo to see it full size.',
      'A delay or detour posted by dispatch shows at the top of the route.',
      '"No service" means no buses are running that route at all today.',
    ],
  },
  {
    id: 'explore',
    title: 'Exploring Hattiesburg',
    summary: "What's on this week, places worth going, and how to get to them.",
    steps: [
      "This week shows events around town, with whether a bus can get you there and home. Tap one to plan a trip to it.",
      'Browse by category, or scroll the whole list.',
      'Pull down to refresh if something looks out of date.',
      'Tap a place to plan a trip straight there.',
    ],
  },
  {
    id: 'alerts',
    title: 'Alerts, fares and help',
    summary: 'Delays, detours and anything else dispatch needs you to know, and where to find the rest.',
    steps: [
      'The bell on the home screen carries a dot when something is new.',
      'Tap an affected route in an alert to open that route.',
      'Turn notifications on to hear about a delay before you leave the house.',
      'The circled i at the top of Home opens fares, paratransit, and how to reach HCT: phone, email, address, website and social pages.',
      'Something wrong? Report something, at the bottom of a route or trip, sends a note to HCT. Send feedback in Settings does the same.',
      'The book at the top of any screen opens this help, at the part about that screen.',
    ],
  },
  {
    id: 'refresh',
    title: 'Keeping times up to date',
    summary: 'Most of the app updates on its own. Here is what to do when something looks out of date.',
    steps: [
      'Buses on the map move by themselves every few seconds while service is running.',
      'When dispatch changes a route, a delay or a stop, the app fetches it straight away and says "Route information was just updated".',
      'To check for changes yourself, tap the circular arrow at the top of Home, or pull down on Home.',
      'Pull down on Explore to refresh the events and places.',
      'If you see "Offline", the app cannot reach the internet and is showing the times it saved last. Tap Retry once you have signal.',
    ],
  },
]

export default function TutorialSheet() {
  const theme = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { topic } = useLocalSearchParams<{ topic?: string }>()
  const [clips, setClips] = useState<Record<string, string | null>>(knownClips ?? {})
  //someone who has asked their phone to cut down on motion gets the first frame, not a loop
  const [reduceMotion, setReduceMotion] = useState(false)
  //set once the rider scrolls by hand, so a clip arriving late never yanks the page out from under them
  const scrolledByHand = useRef(false)

  const scroller = useRef<ScrollView>(null)
  //where each section starts, measured as it lays out. the sheet cannot scroll to a section
  //before it knows where the section is, which is why this is onLayout rather than a constant
  const offsets = useRef<Record<string, number>>({})
  const [jumped, setJumped] = useState(false)
  //sections the rider has scrolled to, whose clip may now load. every clip used to download the
  //moment help opened - five recordings, over twenty megabytes, for someone who came to read one
  //topic. storage bills by what it sends, so a clip now only comes down once its section is near
  //the screen. a section stays in here once seen, so scrolling back up never reloads anything
  const [seen, setSeen] = useState<Record<string, boolean>>({})
  const heights = useRef<Record<string, number>>({})
  const viewport = useRef({ y: 0, height: 0 })

  //a little past the bottom of the screen counts as near, so a clip has started before it scrolls in
  const LOOK_AHEAD = 300
  const markSeen = () => {
    const { y, height } = viewport.current
    if (!height) return
    const near = TOPICS.filter((t) => {
      const top = offsets.current[t.id]
      if (top === undefined || seen[t.id]) return false
      return top < y + height + LOOK_AHEAD && top + (heights.current[t.id] ?? 0) > y
    })
    if (near.length) setSeen((cur) => ({ ...cur, ...Object.fromEntries(near.map((t) => [t.id, true])) }))
  }

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {})
    findClips().then((found) => {
      setClips(found)
      //clips arriving above the topic push it down the page. if the rider has not moved, take
      //them to it again once the sections have been measured in their new places
      if (!scrolledByHand.current && Object.values(found).some(Boolean)) setJumped(false)
    })
  }, [])

  const jumpToTopic = () => {
    if (jumped || !topic) return
    const y = offsets.current[topic]
    if (y === undefined) return
    setJumped(true)
    //a beat after layout, or the scroll lands before the sheet has finished sliding up
    setTimeout(() => {
      scroller.current?.scrollTo({ y: Math.max(0, y - 12), animated: false })
      //a jump does not always report itself as a scroll, so the topic jumped to is marked here
      viewport.current.y = Math.max(0, y - 12)
      markSeen()
    }, 50)
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* the grabber reads as "this pulls down", which is how the sheet closes */}
      <View style={styles.grabberWrap}>
        <View style={[styles.grabber, { backgroundColor: theme.border }]} />
      </View>

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={[styles.title, { color: theme.text }]}>How HCTGo works</Text>
        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12} accessibilityLabel="Close help">
          <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={theme.textMuted} size={18} />
        </Pressable>
      </View>

      <ScrollView
        ref={scroller}
        onScrollBeginDrag={() => { scrolledByHand.current = true }}
        onLayout={(e) => { viewport.current.height = e.nativeEvent.layout.height; markSeen() }}
        onScroll={(e) => { viewport.current.y = e.nativeEvent.contentOffset.y; markSeen() }}
        scrollEventThrottle={200}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40, paddingHorizontal: 20 }}
      >
        {TOPICS.map((t) => (
          <View
            key={t.id}
            onLayout={(e) => {
              offsets.current[t.id] = e.nativeEvent.layout.y
              heights.current[t.id] = e.nativeEvent.layout.height
              jumpToTopic()
              markSeen()
            }}
            style={[styles.section, { borderBottomColor: theme.border }]}
          >
            <Text style={[styles.sectionTitle, { color: theme.text }]}>{t.title}</Text>
            <Text style={[styles.summary, { color: theme.textSecondary }]}>{t.summary}</Text>

            {/* the box is held at full size before the clip loads, so nothing below it jumps when
                it arrives and the measured positions above stay true */}
            {!!clips[t.id] && !seen[t.id] && (
              <View style={[styles.media, { backgroundColor: theme.backgroundElement }]} />
            )}
            {!!clips[t.id] && seen[t.id] && (
              <Image
                source={{ uri: clips[t.id]! }}
                style={[styles.media, { backgroundColor: theme.backgroundElement }]}
                //contain, so a tall phone recording shows whole rather than cropped to the box
                contentFit="contain"
                transition={200}
                autoplay={!reduceMotion}
                //keeps it on the device after the first view, so help costs one download
                cachePolicy="disk"
                accessibilityLabel={`Screen recording: ${t.title}`}
              />
            )}

            {t.steps.map((step, i) => (
              <View key={i} style={styles.step}>
                <Text style={[styles.stepNumber, { color: theme.textMuted }]}>{i + 1}</Text>
                <Text style={[styles.stepText, { color: theme.textSecondary }]}>{step}</Text>
              </View>
            ))}
          </View>
        ))}

        <Text style={[styles.footer, { color: theme.textMuted }]}>
          Times come from Hub City Transit's published timetable. Live buses are shown as they
          report in, so treat both as a good guide rather than a promise.
        </Text>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  grabberWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
  grabber: { width: 40, height: 4, borderRadius: 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  section: { paddingVertical: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  summary: { fontSize: 14.5, lineHeight: 21, marginTop: 4, marginBottom: 12 },
  //tall enough for a phone screen recording to be readable
  media: { width: '100%', height: 420, borderRadius: 12, marginBottom: 14 },
  step: { flexDirection: 'row', gap: 12, marginBottom: 10 },
  stepNumber: { fontSize: 13, fontWeight: '800', width: 14, lineHeight: 20 },
  stepText: { flex: 1, fontSize: 14.5, lineHeight: 20 },
  footer: { fontSize: 12.5, lineHeight: 18, paddingTop: 20 },
})
