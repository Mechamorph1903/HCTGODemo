import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTransitData } from '@/context/TransitDataContext'
import { useServiceStatus } from '@/context/ServiceStatusContext'
import { useTheme } from '@/hooks/use-theme'
import HelpButton from '@/components/HelpButton'
import DataUpdatedNotice from '@/components/DataUpdatedNotice'
import { routeLabel } from '@/utils/routeNames'
import { fonts } from '@/constants/fonts'
import { fadedColor, readableTextColor } from '@/utils/contrast'
import { Fonts, Status } from '@/constants/theme'
import { skippedStopsOf } from '@/utils/detour'

//the band along the bottom of a card when something is wrong with the route, or null when it is
//running normally. suspended comes first: with no buses coming, how late they are does not matter.
//amber for late or detoured and red for no buses, the same as the strip on the route's own page.
//a route skipping stops is on a detour, and can be late at the same time
const bandOf = (route: any, skipped: number, noService: boolean) => {
  if (noService) {
    return { text: 'NO SERVICE', aside: '', color: Status.dark.dangerText, icon: { ios: 'exclamationmark.triangle.fill', android: 'warning' } }
  }
  const posted = route.routeStatus?.status === 'Active' ? route.routeStatus : null
  if (posted?.type === 'Delay') {
    return {
      text: skipped ? 'DELAYED · DETOUR' : 'DELAYED',
      aside: Number(posted.time) > 0 ? `+${posted.time} MIN` : '',
      color: Status.dark.warningText,
      icon: { ios: 'clock.fill', android: 'schedule' },
    }
  }
  if (!posted && !skipped) return null
  return {
    text: 'DETOUR',
    aside: skipped ? `${skipped} ${skipped === 1 ? 'STOP' : 'STOPS'} SKIPPED` : '',
    color: Status.dark.warningText,
    icon: { ios: 'exclamationmark.triangle.fill', android: 'warning' },
  }
}

export default function RoutesPage() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { routes, allStops, loading } = useTransitData()
  const { halted: serviceHalted } = useServiceStatus()

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color="#3B82F6" style={{ marginTop: 40 }} />
      </View>
    )
  }

  //deactivated routes shouldn't be offered to riders at all — the home map already
  //filters this way, this list previously didn't
  const visible = routes.filter((r: any) => r.isActive !== false)
  const activeSpecials = visible.filter((r: any) => r.isSpecial)
  const regularRoutes = visible.filter((r: any) => !r.isSpecial)

  const renderRouteCard = (route: any, index: number) => {
    //a halt stops every route, so each card says so. nothing is saved on the routes themselves, which
    //is why they go back to what they were, delays and suspensions included, once it is lifted
    const noService = serviceHalted || !!route.outOfService
    //a route with no buses stays in the list, faded. hiding it would read as the app losing it
    const cardColor = noService && route.color ? fadedColor(route.color, theme.background) : route.color
    //black or white, whichever reads better on that colour (see utils/contrast.ts)
    const onRoute = readableTextColor(cardColor, theme.text)
    const band = bandOf(route, skippedStopsOf(route, allStops).length, noService)
    return (
    <Pressable
      accessibilityRole="button"
      key={route.id}
      onPress={() => router.push(`/route/${route.id}` as any)}
      //the shadow stays on the outside, so each card still looks stacked on the one above it, and
      //falls across that card's band too
      style={[{ backgroundColor: theme.background }, index > 0 && styles.cardShadow]}
    >
      <View style={[styles.cardBody, { backgroundColor: cardColor }]}>
        <View style={styles.nameCol}>
          <Text style={[styles.routeName, { color: onRoute }]}>
            {routeLabel(route, 'Line')} {route.alt}
          </Text>
          {route.passThru && Array.isArray(route.passThru) && route.passThru.length > 0 && (
            <View style={styles.passRow}>
              <Text style={[styles.passText, { color: onRoute, opacity: 0.8 }]} numberOfLines={1}>
                {route.passThru.join('  ·  ')}
              </Text>
            </View>
          )}
        </View>

        <SymbolView name={{ ios: 'arrow.right', android: 'arrow_forward' }} tintColor={onRoute} size={38} />
      </View>

      {band && (
        <View style={styles.band}>
          <SymbolView name={band.icon as any} tintColor={band.color} size={16} />
          <Text style={[styles.bandText, styles.bandTitle, { color: band.color }]} numberOfLines={1}>{band.text}</Text>
          {!!band.aside && <Text style={[styles.bandText, { color: band.color }]}>{band.aside}</Text>}
        </View>
      )}
    </Pressable>
    )
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background,  paddingTop: insets.top}]}>
    <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Bus Routes</Text>
        {/* just help. the tab's own icon used to sit beside it as decoration, and the tutorial
            behind this button now does the explaining that icon was standing in for */}
        <HelpButton topic="routes" />
    </View>
    <DataUpdatedNotice />
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 1 }}>
      {/* only split into labelled sections when there's actually a special route
          running — otherwise a lone "Regular Routes" heading is just noise */}
      {activeSpecials.length > 0 ? (
        <>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>SPECIAL ROUTES</Text>
          <View style={styles.list}>
            {activeSpecials.map(renderRouteCard)}
          </View>
          <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 20 }]}>REGULAR ROUTES</Text>
          <View style={styles.list}>
            {regularRoutes.map(renderRouteCard)}
          </View>
        </>
      ) : (
        <View style={styles.list}>
          {regularRoutes.map(renderRouteCard)}
        </View>
      )}
    </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 16 },
  title: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  list: { paddingHorizontal: 0, gap: 0 },
  sectionLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 1.5, paddingHorizontal: 20, marginBottom: 8 },
  cardBody: {
    height: 180,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 28,
    paddingRight: 20,
    paddingVertical: 25,
    gap: 12,
  },
  //under the body rather than over it, so a card with a band keeps the same room for its name as
  //the others. near black on every route colour and in both themes, like the sign on the front of
  //a bus - not full black, which swallows the next card's shadow. it casts none itself: it is part
  //of its card, and the shadow comes from the card below
  band: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40,
    paddingLeft: 28, paddingRight: 20, paddingVertical: 8, backgroundColor: '#26262B',
  },
  bandText: { fontSize: 14, fontWeight: '700', letterSpacing: 2, fontFamily: Fonts?.mono },
  bandTitle: { flex: 1 },
  cardShadow: {boxShadow: '0 -8px 12px rgba(0,0,0,0.35)',},
  colorDot: { width: 20, height: 20, borderRadius: 6 },
  nameCol: { flex: 1, gap: 4 },
  routeName: { fontSize: 28, fontFamily: fonts.heading4 },
  passRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  passText: { fontSize: 14 },
})