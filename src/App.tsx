//the web build's root, standing in for the phone app's app/_layout.tsx and app/(tabs)/_layout.tsx.
//the providers are the same ones in the same order; what differs is that expo-router's file based
//navigation is spelled out here with react-router, and the app sits in a phone-width column so it
//looks like the phone app on a desktop screen
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import MapboxGL from '@rnmapbox/maps'
import { SymbolView } from 'expo-symbols'
import { useFonts } from 'expo-font'
import { Screen } from 'expo-router'

import { AuthProvider } from '@/context/AuthContext'
import { BusPositionsProvider } from '@/context/BusPositionsContext'
import { ThemeProvider } from '@/context/ThemeContext'
import { TransitDataProvider } from '@/context/TransitDataContext'
import { FavoriteStopsProvider } from '@/context/FavoriteStopsContext'
import { ServiceStatusProvider } from '@/context/ServiceStatusContext'
import ServiceHaltFrame from '@/components/ServiceHaltFrame'
import { fontAssets } from '@/constants/fonts'
import { useTheme } from '@/hooks/use-theme'
import { AlertHost } from '@/web/alert'
import { useThemeContext } from '@/context/ThemeContext'
import { useTripActive } from '@/utils/tripActive'

import HomeScreen from '@/app/(tabs)/index'
import RoutesScreen from '@/app/(tabs)/routes'
import TripScreen from '@/app/(tabs)/trip'
import ExploreScreen from '@/app/(tabs)/explore'
import SettingsScreen from '@/app/(tabs)/settings'
import RouteScreen from '@/app/route/[route]'
import InfoScreen from '@/app/info'
import AlertsScreen from '@/app/alerts'
import AccountScreen from '@/app/account'
import TutorialScreen from '@/app/tutorial'
import SearchScreen from '@/app/search'
import AttributionsScreen from '@/app/attributions'
import FeedbackScreen from '@/app/feedback'

MapboxGL.setAccessToken(import.meta.env.VITE_MAPBOX_TOKEN ?? '')

//the five tabs, as the phone's (tabs)/_layout.tsx lists them
const TABS = [
  { path: '/', title: 'Home', icon: 'home', Component: HomeScreen },
  { path: '/routes', title: 'Routes', icon: 'directions_bus', Component: RoutesScreen },
  { path: '/trip', title: 'Trip', icon: 'map', Component: TripScreen },
  { path: '/explore', title: 'Explore', icon: 'explore', Component: ExploreScreen },
  { path: '/settings', title: 'Settings', icon: 'settings', Component: SettingsScreen },
]

//screens that open over the tabs. the tabs stay mounted underneath, so closing one of these
//returns to the tab exactly as it was, a trip in progress included
const STACK: { match: RegExp, param?: string, Component: React.ComponentType }[] = [
  { match: /^\/route\/([^/]+)\/?$/, param: 'route', Component: RouteScreen },
  { match: /^\/info\/?$/, Component: InfoScreen },
  { match: /^\/alerts\/?$/, Component: AlertsScreen },
  { match: /^\/account\/?$/, Component: AccountScreen },
  { match: /^\/tutorial\/?$/, Component: TutorialScreen },
  { match: /^\/search\/?$/, Component: SearchScreen },
  { match: /^\/attributions\/?$/, Component: AttributionsScreen },
  { match: /^\/feedback\/?$/, Component: FeedbackScreen },
]

const queryParams = (search: string) => Object.fromEntries(new URLSearchParams(search))

function Navigator() {
  const theme = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const path = location.pathname.replace(/\/+$/, '') || '/'

  const tab = TABS.find((t) => t.path === path)
  const stack = useMemo(() => {
    for (const s of STACK) {
      const m = path.match(s.match)
      if (m) return { screen: s, params: { ...queryParams(location.search), ...(s.param ? { [s.param]: decodeURIComponent(m[1]) } : {}) } }
    }
    return null
  }, [path, location.search])

  //the tab showing under any screen opened over it
  const [lastTab, setLastTab] = useState('/')
  useEffect(() => { if (tab) setLastTab(tab.path) }, [tab])

  //an address that is neither a tab nor a screen goes home
  useEffect(() => { if (!tab && !stack) navigate('/', { replace: true }) }, [tab, stack, navigate])

  const activeTab = tab?.path ?? lastTab
  const tripActive = useTripActive()
  const { isDark } = useThemeContext()

  return (
    <View style={styles.fill}>
      <View style={styles.fill}>
        {TABS.map(({ path: tabPath, Component }) => {
          const focused = !stack && activeTab === tabPath
          return (
            <View key={tabPath} style={[styles.layer, activeTab !== tabPath && styles.hidden]}>
              <Screen focused={focused} params={focused ? queryParams(location.search) : {}}>
                <Component />
              </Screen>
            </View>
          )
        })}
      </View>

      <View accessibilityRole="tablist" style={[styles.tabBar, { backgroundColor: theme.background, borderTopColor: theme.border }]}>
        {TABS.map(({ path: tabPath, title, icon }) => {
          const selected = activeTab === tabPath
          //the Trip tab is solid red while a trip is running and another tab is open, as on the phone
          const isTrip = tabPath === '/trip'
          const color = selected ? '#5790ed' : isTrip && tripActive ? (isDark ? '#F87171' : '#DC2626') : theme.textSecondary
          return (
            <Pressable
              key={tabPath}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={isTrip && tripActive ? 'Trip, trip in progress' : title}
              onPress={() => navigate(tabPath)}
              style={styles.tab}
            >
              <SymbolView name={icon} tintColor={color} size={22} />
              <Text style={[styles.tabLabel, { color }]}>{title}</Text>
            </Pressable>
          )
        })}
      </View>

      {stack && (
        <View style={[styles.layer, styles.overlay, { backgroundColor: theme.background }]}>
          <Screen focused params={stack.params}>
            <stack.screen.Component />
          </Screen>
        </View>
      )}
    </View>
  )
}

function Frame() {
  const theme = useTheme()
  //the page around the phone column takes the app's background, so dark mode is dark edge to edge
  useEffect(() => {
    document.body.style.backgroundColor = theme.backgroundElement
    document.documentElement.style.colorScheme = theme.background === '#000000' ? 'dark' : 'light'
  }, [theme])

  return (
    <View style={[styles.frame, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <AuthProvider>
        <TransitDataProvider>
          <FavoriteStopsProvider>
          <ServiceStatusProvider>
            <BusPositionsProvider>
              <ServiceHaltFrame>
                <Navigator />
              </ServiceHaltFrame>
            </BusPositionsProvider>
          </ServiceStatusProvider>
          </FavoriteStopsProvider>
        </TransitDataProvider>
      </AuthProvider>
      <AlertHost />
    </View>
  )
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts(fontAssets)
  if (!fontsLoaded && !fontError) return null
  return (
    <ThemeProvider>
      <Frame />
    </ThemeProvider>
  )
}

const styles = StyleSheet.create({
  frame: {
    height: '100%' as any,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    overflow: 'hidden',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  fill: { flex: 1, minHeight: 0 },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  hidden: { display: 'none' },
  overlay: { zIndex: 10 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingBottom: 8 },
  tab: { flex: 1, alignItems: 'center', gap: 2 },
  tabLabel: { fontSize: 11, fontWeight: '500' },
})
