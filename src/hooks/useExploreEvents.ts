import { useCallback, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/data/firebase'

// What is on in Hattiesburg, cached the same way the places directory is.
//
// The list is one document that changes once a morning, so it is read at most every few hours, or
// when the rider pulls down. A listener would hold a connection open all day for one change.
const CACHE_KEY = 'exploreEvents.v1'
const CACHE_STALE_MS = 6 * 60 * 60 * 1000

type Cached = { events: any[], hidden: string[], savedAt: number }

export function useExploreEvents() {
  const [events, setEvents] = useState<any[]>([])
  const [refreshing, setRefreshing] = useState(false)

  //staff can hide an event from the dashboard. it is dropped here so no screen has to remember to
  const show = (list: any[], hidden: string[]) => {
    const hide = new Set(hidden || [])
    setEvents((list || []).filter((e) => !hide.has(e.id)))
  }

  const fetchEvents = useCallback(async () => {
    const snap = await getDoc(doc(db, 'explore', 'events'))
    const data = snap.data() ?? {}
    const cached: Cached = { events: data.events ?? [], hidden: data.hidden ?? [], savedAt: Date.now() }
    show(cached.events, cached.hidden)
    //an empty list is not kept: it is what the app sees before the first sync has run, and keeping
    //it would hide the events for six hours after they arrive
    if (!cached.events.length) return
    try {
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cached))
    } catch (error) {
      console.log('could not write events cache:', error)
    }
  }, [])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await fetchEvents()
    } catch (error) {
      console.log('events refresh failed, keeping what we have:', error)
    }
    setRefreshing(false)
  }, [fetchEvents])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      let fresh = false
      try {
        const raw = await AsyncStorage.getItem(CACHE_KEY)
        if (raw && !cancelled) {
          const cached = JSON.parse(raw) as Cached
          show(cached.events, cached.hidden)
          fresh = !!cached.savedAt && Date.now() - cached.savedAt < CACHE_STALE_MS
        }
      } catch (error) {
        console.log('could not read events cache:', error)
      }
      if (!fresh && !cancelled) {
        try {
          await fetchEvents()
        } catch (error) {
          console.log('could not load events:', error)
        }
      }
    }
    load()
    return () => { cancelled = true }
  }, [fetchEvents])

  return { events, refreshing, refresh }
}
