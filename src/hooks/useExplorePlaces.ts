import { useCallback, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { collection, doc, getDoc, getDocs } from 'firebase/firestore'
import { db } from '@/data/firebase'

// The local directory, cached the same way routes and stops are.
//
// The directory used to be read in full every time the Explore tab mounted - one Firestore read
// per place, per visit, per rider. It is also the list least likely to have changed: staff publish
// it from the admin Places page now and then, and a cafe does not move between two taps of a tab.
//
// So the cache is the source the screen paints from, and the network is only touched when the
// cache is missing, a day old, or the rider pulls to refresh.
//v2 because the directory moved: phones holding the old cache fetch once more, from the new place.
//a day rather than a week, now that checking costs one read instead of one per place
const CACHE_KEY = 'explorePlaces.v2'
const CACHE_STALE_MS = 24 * 60 * 60 * 1000

type Cached = { places: any[], savedAt: number }

export function useExplorePlaces() {
  const [places, setPlaces] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)

  //the whole directory is one document, explore/places, which the admin Places page publishes -
  //one read however many places there are. until the first publish it is not there yet, and the
  //old collection of one document per place is read instead, so nothing breaks in between
  const fetchFromFirestore = useCallback(async () => {
    const published = await getDoc(doc(db, 'explore', 'places'))
    const fetched: any[] = published.exists()
      ? (published.data().places ?? [])
      : (await getDocs(collection(db, 'explore_places'))).docs.map((d) => ({ id: d.id, ...d.data() }))
    const savedAt = Date.now()

    setPlaces(fetched)
    setLastUpdated(savedAt)

    //written after the state, so a serialisation problem can never stop the screen rendering
    try {
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ places: fetched, savedAt } as Cached))
    } catch (error) {
      console.log('could not write places cache:', error)
    }
    return fetched
  }, [])

  //pull to refresh. keeps whatever is on screen if the network says no, because a list of places
  //from this morning beats an empty screen
  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await fetchFromFirestore()
    } catch (error) {
      console.log('places refresh failed, keeping what we have:', error)
    }
    setRefreshing(false)
  }, [fetchFromFirestore])

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      let fresh = false
      try {
        const raw = await AsyncStorage.getItem(CACHE_KEY)
        if (raw && !cancelled) {
          const { places: cachedPlaces, savedAt } = JSON.parse(raw) as Cached
          setPlaces(cachedPlaces ?? [])
          setLastUpdated(savedAt ?? null)
          setLoading(false)
          fresh = !!savedAt && Date.now() - savedAt < CACHE_STALE_MS
        }
      } catch (error) {
        console.log('could not read places cache:', error)
      }

      if (!fresh && !cancelled) {
        try {
          await fetchFromFirestore()
        } catch (error) {
          console.log('could not load places:', error)
        }
      }
      if (!cancelled) setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [fetchFromFirestore])

  return { places, loading, refreshing, refresh, lastUpdated }
}
