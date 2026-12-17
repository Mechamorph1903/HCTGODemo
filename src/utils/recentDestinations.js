import AsyncStorage from '@react-native-async-storage/async-storage'
import { distanceMeters } from './navigation'

//the places this rider has recently planned a trip to, kept on the phone only. where someone
//goes is personal, and none of it is needed off the device: it makes the next trip quicker, it
//works with no signal, and choosing one skips both mapbox calls a typed search costs (suggest,
//then retrieve), because the coordinates are already here.
//
//each place counts how many times it has been picked, so the ones a rider keeps returning to
//can be marked. more are kept than shown, so a count survives a few weeks of other trips.

const STORAGE_KEY = 'recentDestinations.v1'
//the addresses looked up in the stop search. kept apart from trip destinations: somewhere a rider
//checks for nearby stops is not somewhere they are planning to go, and mixing the two would
//crowd each list with the other's places
export const STOP_SEARCH_KEY = 'recentStopSearches.v1'
export const SHOWN = 5
export const KEPT = 20
//picked this often, a place is one of "theirs" and gets marked as such
export const FREQUENT_AT = 3

//the same place, even when it comes back with a slightly different name or pin. mapbox ids are
//stable for a place, so they are the first test; failing that, the same name within 50m
const samePlace = (a, b) =>
	(a.id && b.id && a.id === b.id) ||
	(a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
		distanceMeters(a.coords[0], a.coords[1], b.coords[0], b.coords[1]) < 50)

//a picked place added to the list, or its count raised if it is already there. pure - takes the
//list and returns the next one - so it can be tested without a phone
export const recordDestination = (list, place, now = Date.now()) => {
	const existing = list.find((p) => samePlace(p, place))
	const rest = list.filter((p) => p !== existing)

	const updated = {
		id: place.id ?? existing?.id ?? null,
		name: place.name,
		address: place.address ?? existing?.address ?? '',
		coords: place.coords,
		count: (existing?.count ?? 0) + 1,
		lastUsed: now,
	}

	return [updated, ...rest]
		.sort((a, b) => b.lastUsed - a.lastUsed)
		.slice(0, KEPT)
}

//what the destination box shows: the most recent few, newest first, each marked if frequent
export const recentForDisplay = (list) =>
	list.slice(0, SHOWN).map((p) => ({ ...p, frequent: p.count >= FREQUENT_AT }))

//reading and writing never throw - a failed read is simply an empty history, and a failed write
//only means this pick is not remembered, neither of which is worth interrupting a trip over
//key picks which list. left out, it is the trip planner's, so trip.tsx needs no change
export const loadRecentDestinations = async (key = STORAGE_KEY) => {
	try {
		const stored = await AsyncStorage.getItem(key)
		const list = stored ? JSON.parse(stored) : []
		return Array.isArray(list) ? list : []
	} catch {
		return []
	}
}

export const saveRecentDestinations = async (list, key = STORAGE_KEY) => {
	try {
		await AsyncStorage.setItem(key, JSON.stringify(list))
	} catch (err) {
		console.log('could not save recent destinations:', err)
	}
}
