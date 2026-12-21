import AsyncStorage from '@react-native-async-storage/async-storage'
import { doc, getDocFromServer } from 'firebase/firestore'
import { db } from '@/data/firebase'

//HCT's phone number, email, address, websites and social pages, as staff set them on the
//dashboard's Info page. one document, system/contact.
//
//kept on the phone the same way the fare table is (see fareStore): read again only when the
//dashboard stamps contactUpdated on system/transitVersion, which the app already listens to, or
//when the copy is a month old. so the info page and settings fill at once and work with no signal,
//and opening them costs nothing.

const STORAGE_KEY = 'contact.v1'
//in case a change ever misses the stamp
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

//the social sites the dashboard offers, and the name a rider sees for each
export const SOCIAL_NAMES = {
	facebook: 'Facebook',
	instagram: 'Instagram',
	x: 'X',
	youtube: 'YouTube',
	tiktok: 'TikTok',
	linkedin: 'LinkedIn',
}

//only what the pages show, as plain strings, so nothing odd from the document goes into storage
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const clean = (data) => ({
	phone: text(data?.phone),
	email: text(data?.email),
	address: text(data?.address),
	links: (Array.isArray(data?.links) ? data.links : [])
		.map((l) => ({ label: text(l?.label), url: text(l?.url) }))
		.filter((l) => l.url),
	socials: (Array.isArray(data?.socials) ? data.socials : [])
		.map((s) => ({ platform: text(s?.platform), url: text(s?.url) }))
		.filter((s) => s.url),
})

//the saved copy, or null if there is none or it cannot be read
export const loadCachedContact = async () => {
	try {
		const raw = await AsyncStorage.getItem(STORAGE_KEY)
		if (!raw) return null
		const saved = JSON.parse(raw)
		return saved?.contact ? saved : null
	} catch {
		return null
	}
}

//whether the saved copy should be replaced. contactVersion is the dashboard's stamp in ms, or null
//while it has not arrived yet - in which case only a missing or month-old copy is fetched
export const contactNeedsFetch = (saved, contactVersion, now = Date.now()) => {
	if (!saved || !saved.fetchedAt) return true
	if (now - saved.fetchedAt > MAX_AGE_MS) return true
	return !!contactVersion && contactVersion > saved.fetchedAt
}

//reads system/contact once and keeps it. FromServer so no signal is an error rather than an empty
//answer saved over the good copy (see fareStore). no document yet is an empty contact, not an error
export const fetchContact = async () => {
	const snap = await getDocFromServer(doc(db, 'system', 'contact'))
	const saved = { contact: clean(snap.exists() ? snap.data() : {}), fetchedAt: Date.now() }
	AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch((err) => console.log('could not save contact:', err))
	return saved
}
