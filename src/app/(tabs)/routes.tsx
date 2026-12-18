import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { useTransitData } from '@/context/TransitDataContext'
import { useTheme } from '@/hooks/use-theme'
import HelpButton from '@/components/HelpButton'
import DataUpdatedNotice from '@/components/DataUpdatedNotice'
import { routeLabel } from '@/utils/routeNames'
import { fonts } from '@/constants/fonts'
import { readableTextColor } from '@/utils/contrast'

export default function RoutesPage() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { routes, loading } = useTransitData()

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
    //black or white, whichever reads better on this route's colour (see utils/contrast.ts)
    const onRoute = readableTextColor(route.color, theme.text)
    return (
    <Pressable
      accessibilityRole="button"
      key={route.id}
      onPress={() => router.push(`/route/${route.id}` as any)}
      style={[
        styles.card,
        { borderColor: route.color, backgroundColor: route.color},
        //suspended routes stay in the list, faded. hiding one would read as the app losing it
        route.outOfService && { opacity: 0.55 },
        index > 0 && styles.cardShadow,
      ]}
    >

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

      <View style={styles.statusCol}>
        {route.outOfService ? (
          <View style={[styles.statusBadge, { borderColor: theme.textMuted, backgroundColor: theme.background }]}>
            <View style={[styles.pingDot, { backgroundColor: theme.textMuted }]} />
            <Text style={{ fontSize: 12, fontWeight: '700', fontFamily: 'monospace', color: theme.textMuted }}>
              No service
            </Text>
          </View>
        ) : route.routeStatus?.status === "Active" && (
          <View style={[styles.statusBadge, route.routeStatus.type === "Delay"
            ? { borderColor: '#F59E0B', backgroundColor: theme.background }
            : { borderColor: '#EF4444', backgroundColor: theme.background }
          ]}>
            <View style={[styles.pingDot, { backgroundColor: route.routeStatus.type === "Delay" ? '#F59E0B' : '#EF4444' }]} />
            <Text style={{ fontSize: 12, fontWeight: '700', fontFamily: 'monospace', color: route.routeStatus.type === "Delay" ? '#F59E0B' : '#EF4444' }}>
              {route.routeStatus.type === "Delay" ? "Delay" : "Detour"}
            </Text>
          </View>
        )}
      </View>

      <SymbolView name={{ ios: 'arrow.right', android: 'arrow_forward' }} tintColor={onRoute} size={38} />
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
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 8,
    paddingHorizontal: 20,
    paddingVertical: 25,
    minHeight: 80,
    height: 180,
    gap: 12,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  cardShadow: {boxShadow: '0 -8px 12px rgba(0,0,0,0.35)',},
  colorDot: { width: 20, height: 20, borderRadius: 6 },
  nameCol: { flex: 1, gap: 4 },
  routeName: { fontSize: 28, fontFamily: fonts.heading4 },
  passRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  passText: { fontSize: 14 },
  statusCol: { marginRight: 4 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  pingDot: { width: 6, height: 6, borderRadius: 3 },
})