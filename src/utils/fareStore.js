import AsyncStorage from '@react-native-async-storage/async-storage'
import { collection, getDocsFromServer } from 'firebase/firestore'
import { db } from '@/data/firebase'

//The fare table, kept on the phone.
//
//fares change maybe once a year, but the info page used to hold a live listener on fareType and
//read every fare each time it opened. now the phone keeps the last copy and only asks again when
//the dashboard says fares changed - it stamps faresUpdated on system/transitVersion, which the
//app already listens to for route changes, so knowing costs nothing extra.
//
//the copy also means the fares page still works with no signal, which is where a rider standing
//at a stop deciding if they have exact change often is.

const STORAGE_KEY = 'fares.v1'
//in case a change ever misses the stamp. a month is long enough to cost nothing and short enough
//that a wrong price cannot sit on a phone for good
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

//the saved copy, or null if there is none or it cannot be read
export const loadCachedFares = async () => {
	try {
		const raw = await AsyncStorage.getItem(STORAGE_KEY)
		if (!raw) return null
		const saved = JSON.parse(raw)
		return Array.isArray(saved?.fares) ? saved : null
	} catch {
		return null
	}
}

//whether the saved copy should be replaced. faresVersion is the dashboard's stamp in ms, or null
//while it has not arrived yet - in which case only a missing or month-old copy is fetched
export const faresNeedFetch = (saved, faresVersion, now = Date.now()) => {
	if (!saved || !saved.fetchedAt) return true
	if (now - saved.fetchedAt > MAX_AGE_MS) return true
	return !!faresVersion && faresVersion > saved.fetchedAt
}

//reads fareType once and keeps it. same filter and order the driver app uses, so the price on the
//page and the price the driver logs are the same list
//FromServer so no signal is an error, not an empty fare list saved over the good one - plain
//getDocs answers offline from firestore's in-memory cache, which holds nothing at launch
export const fetchFares = async () => {
	const snap = await getDocsFromServer(collection(db, 'fareType'))
	const fares = snap.docs
		.map((d) => ({ id: d.id, ...d.data() }))
		.filter((f) => f.isActive !== false)
		.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
		//only what the page shows, so no timestamps or other firestore objects go into storage
		.map(({ id, label, description, price }) => ({ id, label: label ?? '', description: description ?? '', price: Number(price ?? 0) }))
	const saved = { fares, fetchedAt: Date.now() }
	AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch((err) => console.log('could not save fares:', err))
	return saved
}
