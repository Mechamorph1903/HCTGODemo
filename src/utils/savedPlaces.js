import AsyncStorage from '@react-native-async-storage/async-storage'

//Home and work, kept on this phone and nowhere else.
//
//not on the rider's account, even when they have one, and never sent to HCT. where someone sleeps
//and works is the most personal thing this app could hold, and nothing about planning a trip needs
//it off the phone: the planner runs here, and the walks from it are cached here.
//
//the phone's own backup is left alone, so a rider who reinstalls or moves to a new phone gets their
//home and work back the way they get any app's data back. that backup is theirs (icloud, google
//drive), not HCT's, and they chose to save the address after being told where it is kept
//
//each one is { name, address, coords: [lat, lng], id } - the same shape as a recent destination,
//so anything that plans to one can plan to the other

const STORAGE_KEY = 'savedPlaces.v1'
export const SAVED_KINDS = ['home', 'work']
export const SAVED_LABELS = { home: 'Home', work: 'Work' }

const valid = (p) =>
	!!p && Array.isArray(p.coords) && p.coords.length === 2 && p.coords.every((n) => typeof n === 'number')

//never throws - a failed read is simply nothing saved yet
export const loadSavedPlaces = async () => {
	try {
		const raw = await AsyncStorage.getItem(STORAGE_KEY)
		const stored = raw ? JSON.parse(raw) : {}
		return {
			home: valid(stored?.home) ? stored.home : null,
			work: valid(stored?.work) ? stored.work : null,
		}
	} catch {
		return { home: null, work: null }
	}
}

export const saveSavedPlaces = async (saved) => {
	try {
		await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
	} catch (err) {
		console.log('could not save home and work:', err)
	}
}

//the coordinates the walk cache should treat as fixed starting points - see setWalkAnchors
export const anchorsOf = (saved) =>
	SAVED_KINDS.map((k) => saved?.[k]?.coords).filter(Boolean)
