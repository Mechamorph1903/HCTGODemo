import { useCallback, useEffect, useMemo, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/data/firebase'
import { DEFAULT_SCHOOLS, School } from '@/constants/schools'
import { schoolFinder } from '@/utils/schoolColors'

//the schools staff set up on the dashboard, kept on the phone and checked once a day like the places
//they colour. one document, explore/schools, so a check is one read. it is not there until staff
//first save a school, and until then the built in list stands
const CACHE_KEY = 'exploreSchools.v1'
const CACHE_STALE_MS = 24 * 60 * 60 * 1000

export function useSchools() {
  const [schools, setSchools] = useState<School[]>(DEFAULT_SCHOOLS)

  //also for pull to refresh. a failure keeps whatever is on screen
  const refresh = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'explore', 'schools'))
      const saved = snap.data()?.schools
      const fetched: School[] = Array.isArray(saved) ? saved : DEFAULT_SCHOOLS
      setSchools(fetched)
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ schools: fetched, savedAt: Date.now() }))
    } catch (error) {
      console.log('could not load schools, keeping what we have:', error)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      let fresh = false
      try {
        const cached = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? 'null')
        if (Array.isArray(cached?.schools) && !cancelled) {
          setSchools(cached.schools)
          fresh = Date.now() - cached.savedAt < CACHE_STALE_MS
        }
      } catch (error) {
        console.log('could not read schools cache:', error)
      }
      if (!fresh && !cancelled) await refresh()
    }
    load()
    return () => { cancelled = true }
  }, [refresh])

  //from a place's name to its school's colours, or null
  const schoolOf = useMemo(() => schoolFinder(schools), [schools])
  return { schoolOf, refresh }
}
