import { View, Text, Pressable, ScrollView, StyleSheet, TextInput, Keyboard, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import * as Location from 'expo-location'
import { useTheme } from '@/hooks/use-theme'
import { useEffect, useMemo, useRef, useState } from 'react'
import { findStopsWithin, retrievePlace, metersToWalkMinutes } from '@/utils/navigation'
import { usePlaceSearch } from '@/hooks/usePlaceSearch'
import { useExplorePlaces } from '@/hooks/useExplorePlaces'
import { routesServingStop } from '@/utils/stopRoutes'
import { useDebounce } from '@/hooks/debounce'
import { useTransitData } from '@/context/TransitDataContext'
import { loadRecentDestinations, saveRecentDestinations, recordDestination, recentForDisplay, STOP_SEARCH_KEY } from '@/utils/recentDestinations'
import { loadSavedPlaces, saveSavedPlaces, SAVED_LABELS } from '@/utils/savedPlaces'
import { announce } from '@/utils/tripAlerts'

//One sheet, two jobs.
//
//opened from Home's search, it finds the stops near a place. opened from the trip planner with
//setPlace=home or setPlace=work, it is where the rider chooses that address instead: picking a place
//saves it and closes the sheet. the trip planner used to do that inside its own To box, which meant
//the box that plans trips sometimes was not planning a trip - confusing for anyone, and worse for
//someone who does not use phones much. a sheet of its own says plainly what is being chosen
export default function StopSearch(){

	const theme = useTheme()
	const router = useRouter()
	const { setPlace: setPlaceParam } = useLocalSearchParams<{ setPlace?: string }>()
	//which saved place this sheet is choosing, or null for the usual stop search
	const settingKind = setPlaceParam === 'home' || setPlaceParam === 'work' ? setPlaceParam : null
	const settingLabel = settingKind ? SAVED_LABELS[settingKind] : ''
	const { allStops, routes } = useTransitData()
	const inputRef = useRef<TextInput>(null)
	const [query, setQuery] = useState("")
	const [place, setPlace] = useState<{ name: string, lat: number, lng: number } | null>(null)
	const debouncedQuery = useDebounce(query, 400)
	//addresses searched before, kept on the phone. picking one skips both mapbox calls, because
	//the coordinates were saved with it. choosing home or work offers the places the rider has
	//planned trips to instead - home is usually somewhere they have already been going
	const [recents, setRecents] = useState<any[]>([])
	const recentsKey = settingKind ? undefined : STOP_SEARCH_KEY
	//the places directory is searched first, and mapbox only when the rider asks - see
	//utils/placeSearch. stops are left out of the stop search, where a stop is its own answer, and
	//kept in for home and work, where living by a stop is a fine answer
	const { places: directory } = useExplorePlaces()
	const finder = usePlaceSearch(() => ({ places: directory, stops: settingKind ? allStops : [] }))
	//finding the rider's own position for "Use my current location"
	const [locating, setLocating] = useState(false)
	const [locateError, setLocateError] = useState('')

	//once, when the sheet opens
	useEffect(() => {
		loadRecentDestinations(recentsKey).then(setRecents)
	}, [recentsKey])

	//to the front of the history, or its count raised if it is already there. choosing home is not
	//a search, so it is not remembered as one
	const remember = (p: any) => {
		if (settingKind) return
		const next = recordDestination(recents, p)
		setRecents(next)
		saveRecentDestinations(next, STOP_SEARCH_KEY)
	}

	//home or work chosen: saved on the phone, said out loud for screen readers, and the sheet closes
	//back to the planner, which picks it up when it comes back into view
	const saveAndClose = async (p: { id?: any, name: string, address?: string, coords: number[] }) => {
		if (!settingKind) return
		const saved = await loadSavedPlaces()
		await saveSavedPlaces({ ...saved, [settingKind]: { id: p.id ?? null, name: p.name, address: p.address ?? '', coords: p.coords } })
		announce(`${settingLabel} saved`)
		router.back()
	}

	//what a pick does with its coordinates, whichever list it came from
	const choose = (p: { id?: any, name: string, address?: string, coords: number[] }) => {
		if (settingKind) { saveAndClose(p); return }
		setPlace({ name: p.name, lat: p.coords[0], lng: p.coords[1] })
		remember(p)
	}

	//a recent address already has its coordinates, so this is all a picked suggestion does,
	//minus the call to mapbox
	const pickRecent = (p: any) => {
		Keyboard.dismiss()
		setQuery(p.name)
		choose(p)
	}

	const clearRecents = () => {
		setRecents([])
		saveRecentDestinations([], recentsKey)
	}

	useEffect(() => {
		if (place || debouncedQuery.trim().length < 2) {
			finder.reset()
			return
		}
		finder.search(debouncedQuery)
	}, [debouncedQuery])

	const pickSuggestion = async (s: any) => {
		finder.reset()
		Keyboard.dismiss()
		//the name goes in the box the moment it is tapped, not once mapbox answers, so the tap is seen
		//to have worked even on a slow connection
		setQuery(s.name)
		//a directory place came with its coordinates, so mapbox is not asked to look it up
		if (s.local) {
			choose({ id: s.id, name: s.name, address: s.address || s.full_address, coords: s.coords })
			return
		}
		const coords = await retrievePlace(s.mapbox_id)
		if (coords?.length !== 2) return
		//history keeps [lat, lng] like the rest of the app. mapbox handed back [lng, lat]
		choose({ id: s.mapbox_id, name: s.name, address: s.full_address, coords: [coords[1], coords[0]] })
	}

	//for someone standing at home: where the phone is, named by the phone's own address lookup,
	//which costs nothing and needs no mapbox
	const useCurrentLocation = async () => {
		setLocateError('')
		setLocating(true)
		try {
			const { status } = await Location.requestForegroundPermissionsAsync()
			if (status !== 'granted') {
				setLocateError('Location is turned off for HCTGo. Search for the address instead.')
				return
			}
			const pos = (await Location.getLastKnownPositionAsync({ maxAge: 60000, requiredAccuracy: 100 }))
				?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }))
			const coords = [pos.coords.latitude, pos.coords.longitude]
			let address = ''
			try {
				const [found] = await Location.reverseGeocodeAsync({ latitude: coords[0], longitude: coords[1] })
				if (found) {
					address = found.formattedAddress
						?? [[found.streetNumber, found.street].filter(Boolean).join(' '), found.city].filter(Boolean).join(', ')
				}
			} catch {
				//no address is fine - the coordinates are what plans the trip
			}
			await saveAndClose({ name: address || 'Current location', address, coords })
		} catch {
			setLocateError('Could not find where you are. Search for the address instead.')
		} finally {
			setLocating(false)
		}
	}

	const nearby = useMemo(() => {
		if (!place) return []

		//only stops a bus really calls at
		const served = allStops.filter((s: any) => {
			const route = routes.find((r: any) => r.id === s.routeId)
			return route && route.isActive !== false && !route.outOfService && !(route.skippedStops || []).includes(s.id)
		})

		//every stop within walking distance, closest first
		const close = findStopsWithin(place.lat, place.lng, served, 800)
			.sort((a: any, b: any) => a.distance - b.distance)

		//one row per pole
		const seen = new Set<string>()
		return close.filter(({ stop }: any) => {
			if (seen.has(stop.name)) return false
			seen.add(stop.name)
			return true
		})
	}, [place, routes, allStops])

	return(
		<View style={[styles.container, { backgroundColor: theme.background }]}>

			<View style={styles.grabberWrap}>
				<View style={[styles.grabber, { backgroundColor: theme.border }]} />
			</View>

			<View style={styles.header}>
				<Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
					{settingKind ? `Set your ${settingKind} address` : 'Find the nearest stops to an address'}
				</Text>
				<Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel={settingKind ? `Close without setting ${settingKind}` : 'Close search'}>
					<SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={theme.textMuted} size={18} />
				</Pressable>
			</View>

			{/* said before anything is chosen, so nobody has to wonder where their address goes */}
			{settingKind && (
				<Text style={[styles.privacyNote, { color: theme.textMuted }]}>
					Saved on this phone. It is never sent to HCT or stored with your account.
				</Text>
			)}

			{/* SearchBar */}
			<Pressable
				onPress={() => inputRef.current?.focus()}
				style={[styles.searchBar, { backgroundColor: theme.inputBackground }]}
			>
				<SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} tintColor={theme.textMuted} size={18} />
				<TextInput
					ref={inputRef}
					value={query}
					onChangeText={(text) => { setQuery(text); setPlace(null) }}
					placeholder={settingKind ? 'Search for a place or address' : 'Enter a place or address'}
					placeholderTextColor={theme.textMuted}
					autoFocus
					autoCorrect={false}
					returnKeyType="search"
					clearButtonMode="while-editing"
					accessibilityLabel={settingKind ? `Search for your ${settingKind} address` : 'Search nearest stops'}
					style={[styles.input, { color: theme.text }]}
				/>
			</Pressable>

			{/* handled: the first tap on a result picks it, instead of only closing the keyboard */}
			<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>

				{/* choosing home or work while standing there: one tap, no typing */}
				{settingKind && !query.trim() && (
					<>
						<Pressable
							onPress={useCurrentLocation}
							disabled={locating}
							accessibilityRole="button"
							accessibilityLabel={`Use my current location as ${settingKind}`}
							style={[styles.suggestRow, { borderBottomColor: theme.border }]}
						>
							{locating
								? <ActivityIndicator size="small" color={theme.textMuted} />
								: <SymbolView name={{ ios: 'location.fill', android: 'my_location' }} tintColor={theme.text} size={18} />}
							<Text style={[styles.suggestName, { color: theme.text }]}>
								{locating ? 'Finding where you are...' : 'Use my current location'}
							</Text>
						</Pressable>
						{!!locateError && (
							<Text accessibilityLiveRegion="polite" style={[styles.empty, { color: theme.textMuted }]}>{locateError}</Text>
						)}
					</>
				)}

				{/* before anything is typed: the last few addresses searched, newest first, in the
				    space the stops will fill once a place is picked. changing your mind about a stop
				    then means one tap here rather than typing the address again. a star marks the
				    ones this rider keeps coming back to */}
				{!place && !query.trim() && recents.length > 0 && (
					<>
						<View style={styles.recentHeader}>
							<Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0 }]}>RECENT</Text>
							<Pressable onPress={clearRecents} hitSlop={8} accessibilityRole="button" accessibilityLabel={settingKind ? 'Clear recent destinations' : 'Clear recent searches'}>
								<Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0 }]}>CLEAR</Text>
							</Pressable>
						</View>
						{recentForDisplay(recents).map((p: any) => (
							<Pressable
								key={`${p.id ?? p.name}-${p.lastUsed}`}
								onPress={() => pickRecent(p)}
								accessibilityRole="button"
								accessibilityLabel={settingKind ? `Recent destination, ${p.name}` : `Recent search, ${p.name}`}
								style={[styles.suggestRow, { borderBottomColor: theme.border }]}
							>
								<SymbolView
									name={p.frequent
										? { ios: 'star.fill', android: 'star' }
										: { ios: 'clock.arrow.circlepath', android: 'history' }}
									tintColor={p.frequent ? '#FACC15' : theme.textMuted}
									size={18}
								/>
								<View style={{ flex: 1 }}>
									<Text style={[styles.suggestName, { color: theme.text }]} numberOfLines={1}>{p.name}</Text>
									{!!p.address && (
										<Text style={[styles.suggestAddress, { color: theme.textMuted }]} numberOfLines={1}>{p.address}</Text>
									)}
								</View>
							</Pressable>
						))}
					</>
				)}

				{/* while typing: HCT's places and stops. mapbox's addresses join them only once the
				    rider asks with the row underneath */}
				{finder.suggestions.map((s) => (
					<Pressable
						key={s.mapbox_id ?? s.id}
						onPress={() => pickSuggestion(s)}
						accessibilityRole="button"
						accessibilityLabel={s.full_address ? `${s.name}, ${s.full_address}` : s.name}
						style={[styles.suggestRow, { borderBottomColor: theme.border }]}
					>
						<SymbolView
							name={s.kind === 'stop'
								? { ios: 'bus', android: 'directions_bus' }
								: { ios: 'mappin.and.ellipse', android: 'location_on' }}
							tintColor={theme.textMuted}
							size={18}
						/>
						<View style={{ flex: 1 }}>
							<Text style={[styles.suggestName, { color: theme.text }]} numberOfLines={1}>{s.name}</Text>
							{!!s.full_address && (
								<Text style={[styles.suggestAddress, { color: theme.textMuted }]} numberOfLines={1}>{s.full_address}</Text>
							)}
						</View>
					</Pressable>
				))}
				{/* nothing in HCT's list: said plainly, with the way to look further right under it */}
				{!place && finder.searched && finder.suggestions.length === 0 && !finder.searchedAddresses && (
					<Text style={[styles.empty, { color: theme.textMuted }]}>No HCT places match "{query.trim()}".</Text>
				)}
				{!place && finder.searched && !finder.searchedAddresses && (
					<Pressable
						onPress={() => finder.searchAll(query)}
						accessibilityRole="button"
						accessibilityLabel="Not listed? Search all addresses"
						style={[styles.suggestRow, { borderBottomColor: theme.border }]}
					>
						<SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} tintColor={theme.text} size={18} />
						<Text style={[styles.suggestName, { color: theme.text }]}>Not listed? Search all addresses</Text>
					</Pressable>
				)}
				{!place && finder.searched && finder.searchedAddresses && finder.suggestions.length === 0 && (
					<Text style={[styles.empty, { color: theme.textMuted }]}>No addresses found. Check the spelling, or try a nearby street.</Text>
				)}

				{/* once a place is picked: the stops near it */}
				{place && (
					<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
						STOPS NEAR {place.name.toUpperCase()}
					</Text>
				)}

				{place && nearby.length === 0 && (
					<Text style={[styles.empty, { color: theme.textMuted }]}>
						No bus stops within a 10 minute walk of this address.
					</Text>
				)}

				{nearby.map(({ stop, distance }: any) => {
					const serving = routesServingStop(stop, allStops, routes)
					const walk = Math.max(1, Math.round(metersToWalkMinutes(distance)))

					return (
						//dismissTo closes this sheet and goes back to the Home already open underneath,
						//carrying the stop with it. push would open a second Home on top of the first
						<Pressable
							key={stop.id}
							onPress={() => router.dismissTo({ pathname: '/', params: { focusStop: stop.id } })}
							accessibilityRole="button"
							accessibilityLabel={`${stop.name}, ${walk} minute walk. Show on the map`}
						>
							<View style={styles.stopRow}>
								<View style={styles.stopBody}>
									<Text style={[styles.stopName, { color: theme.text }]} numberOfLines={2}>{stop.name}</Text>
									<Text style={[styles.stopRoutes, { color: theme.textMuted }]} numberOfLines={1}>
										{serving.map((r: any) => r.name).join(' · ')}
									</Text>
								</View>

								{/* the number big and the unit small, same as the bus times on Home */}
								<View style={styles.walk}>
									<Text style={[styles.walkNumber, { color: theme.text }]}>{walk}</Text>
									<Text style={[styles.walkLabel, { color: theme.textMuted }]}>min walk</Text>
								</View>
							</View>

							{/* the routes that call here, one coloured part each, same bar as favourites */}
							<View style={styles.stopRule}>
								{serving.map((r: any) => (
									<View key={r.id} style={{ flex: 1, backgroundColor: r.color }} />
								))}
							</View>
						</Pressable>
					)
				})}
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	grabberWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
	grabber: { width: 40, height: 4, borderRadius: 2 },
	header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
	//flexShrink lets a long title wrap instead of pushing the close button off the edge
	title: { flexShrink: 1, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
	privacyNote: { fontSize: 13, lineHeight: 18, paddingHorizontal: 20, paddingBottom: 12 },

	searchBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, height: 48, paddingHorizontal: 14, borderRadius: 14 },
	input: { flex: 1, fontSize: 16, paddingVertical: 0 },

	list: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 12 },

	suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
	suggestName: { fontSize: 15, fontWeight: '600' },
	suggestAddress: { fontSize: 12.5, marginTop: 2 },

	sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 8 },

	recentHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 8 },
	empty: { fontSize: 14, lineHeight: 20, paddingVertical: 10 },

	stopRow: { flexDirection: 'row', alignItems: 'center' },
	stopBody: { flex: 1, paddingVertical: 10, paddingRight: 8 },
	stopName: { fontSize: 17, fontWeight: '600' },
	stopRoutes: { fontSize: 13, fontWeight: '600', marginTop: 2 },
	walk: { alignItems: 'flex-end' },
	walkNumber: { fontSize: 18, fontWeight: '800' },
	walkLabel: { fontSize: 12, fontWeight: '600' },
	stopRule: { flexDirection: 'row', height: 3, borderRadius: 1.5, overflow: 'hidden' },
})