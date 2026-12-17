import AsyncStorage from '@react-native-async-storage/async-storage'
import { exportWalkTimes, importWalkTimes } from './navigation'

//The walking times mapbox has measured, kept on the phone between launches.
//
//the planner asks mapbox how long the walks at each end of a trip take, and that is the one
//mapbox cost that grows with every trip planned. a walk from a rider's home to their stop takes
//the same time tomorrow as today, so buying it again every time the app reopens was paying twice
//for one answer. this holds them until the planner needs them again.
//
//only pairs of points and a number of minutes - no names, nothing tied to an account

const STORAGE_KEY = 'walkTimes.v1'
//a new crossing or a closed path does change a walk, rarely. the whole cache is let go after this
//long and learned again, which costs one plan's worth of requests per quarter
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000
//saving waits for the planner to go quiet. a re-plan can fire a few times in a row, and one
//write after the last is all that is needed
const SAVE_DELAY_MS = 3000

let loaded = null
let startedAt = Date.now()
let saveTimer = null

//once per app launch, however many screens ask. a failed or stale read just starts empty
export const loadWalkTimes = () => {
	if (!loaded) {
		loaded = (async () => {
			try {
				const raw = await AsyncStorage.getItem(STORAGE_KEY)
				if (!raw) return
				const stored = JSON.parse(raw)
				if (!stored?.startedAt || Date.now() - stored.startedAt > MAX_AGE_MS) return
				startedAt = stored.startedAt
				importWalkTimes(stored.entries)
			} catch (err) {
				console.log('could not read saved walk times:', err)
			}
		})()
	}
	return loaded
}

//call after any plan. cheap to call often - it only writes once things settle
export const saveWalkTimes = () => {
	if (saveTimer) clearTimeout(saveTimer)
	saveTimer = setTimeout(async () => {
		saveTimer = null
		try {
			await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ startedAt, entries: exportWalkTimes() }))
		} catch (err) {
			console.log('could not save walk times:', err)
		}
	}, SAVE_DELAY_MS)
}
