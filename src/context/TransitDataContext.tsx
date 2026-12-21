import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { db } from '@/data/firebase'
import { collection, doc, getDocsFromServer, onSnapshot } from 'firebase/firestore'

type TransitDataContextType = {
  routes: any[]
  allStops: any[]
  busDocs: any[]
  //the physical stops, with what is at each one (a bench, a shelter). stops point at them by poleId
  poles: any[]
  loading: boolean
  lastUpdated: number | null
  isStale: boolean
  //when routes, stops or buses last arrived because dispatch changed them, rather than on a cold
  //start or a pull to refresh. null until that happens
  freshFromAdminAt: number | null
  //which of those updates the notice has already been shown for, so it is said once, not on every tab
  updateNoticeShownFor: number | null
  markUpdateNoticeShown: (at: number) => void
  //when dispatch last changed the fares, from the same ping document. null until it is heard.
  //the fares page compares it with its saved copy, so fares need no listener of their own
  faresVersion: number | null
  //when the dashboard last changed HCT's contact details, in ms - see utils/contactStore
  contactVersion: number | null
  refresh: () => Promise<boolean>
}

//v3 added poles. a new key, so a phone holding a v2 copy (which has none) fetches once rather than
//going a week without them
const CACHE_KEY = 'transitSnapshot.v3'
const BUS_DOCS_MAX_AGE_MS = 6 * 60 * 60 * 1000
//a week, not a day. this forced re-read of every route, stop and bus (over two hundred documents) was
//the safety net from before dispatch had a way to say something changed. it has one now: every
//edit on the dashboard moves system/transitVersion, and the listener below checks it on every
//launch and while the app is open, fetching the moment it is newer than what the phone holds. so
//a change still arrives within a minute - this only stops paying for a full re-read, every rider,
//every day, of data that had not changed. the week is there in case a change ever misses the ping
const CACHE_STALE_MS = 7 * 24 * 60 * 60 * 1000
//how long after a dashboard change the phone waits before fetching it. each fetch is every route,
//stop, bus and pole (over four hundred reads), and a dashboard session is many saves spread over
//minutes, so fetching on every one paid for the same data again and again on every open phone.
//waiting until the changes have stopped for a minute turns a session into one fetch, and a
//change still arrives within about a minute
const UPDATE_SETTLE_MS = 60 * 1000

const TransitDataContext = createContext<TransitDataContextType>({
  routes: [], allStops: [], busDocs: [], poles: [], loading: true,
  lastUpdated: null, isStale: false, freshFromAdminAt: null,
  updateNoticeShownFor: null, markUpdateNoticeShown: () => {}, faresVersion: null, contactVersion: null, refresh: async () => false,
})

export function TransitDataProvider({ children }: { children: React.ReactNode }) {
  const [routes, setRoutes] = useState<any[]>([])
  const [allStops, setAllStops] = useState<any[]>([])
  const [busDocs, setBusDocs] = useState<any[]>([])
  const [poles, setPoles] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)
  const [isStale, setIsStale] = useState(false)
  const [freshFromAdminAt, setFreshFromAdminAt] = useState<number | null>(null)
  const [updateNoticeShownFor, setUpdateNoticeShownFor] = useState<number | null>(null)
  const [faresVersion, setFaresVersion] = useState<number | null>(null)
  const [contactVersion, setContactVersion] = useState<number | null>(null)

  // 1. Fetches all documents manually (Used on cold starts with old cache, or pull-to-refresh)
  //
  //FromServer, not plain getDocs. offline, getDocs does not fail - it answers from firestore's own
  //cache, which on this app is in memory and empty at launch, so it came back with no routes and no
  //stops as if that were the real answer. that empty list was then shown and saved over the good
  //copy on the phone. FromServer fails outright with no signal, and every caller keeps what it has
  const fetchFromFirestore = useCallback(async () => {
    const [routesSnap, stopsSnap, busesSnap, polesSnap] = await Promise.all([
      getDocsFromServer(collection(db, "routes")),
      getDocsFromServer(collection(db, "stops")),
      getDocsFromServer(collection(db, "buses")),
      getDocsFromServer(collection(db, "poles")),
    ])

    const r: any[] = []
    routesSnap.forEach((doc) => r.push({ id: doc.id, ...doc.data() }))
    const s: any[] = []
    stopsSnap.forEach((doc) => s.push({ ...doc.data(), id: doc.id }))
    const b: any[] = []
    busesSnap.forEach((doc) => b.push({ id: doc.id, ...doc.data() }))
    const p: any[] = []
    polesSnap.forEach((doc) => p.push({ ...doc.data(), id: doc.id }))

    const savedAt = Date.now()
    setRoutes(r)
    setAllStops(s)
    setBusDocs(b)
    setPoles(p)
    setLastUpdated(savedAt)
    setIsStale(false)

    try {
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ routes: r, stops: s, buses: b, poles: p, savedAt }))
    } catch (error) {
      console.log('could not write transit cache:', error)
    }
  }, [])

  //true when fresh data arrived, so a caller can tell a real update from a failed one
  const refresh = useCallback(async () => {
    try {
      await fetchFromFirestore()
      return true
    } catch (error) {
      console.log('transit refresh failed, keeping what we have:', error)
      setIsStale(true)
      return false
    }
  }, [fetchFromFirestore])

  // Bus docs on their own. They are what maps a tracker name to a route, so without them no bus
  // on the map can be matched to anything and none are drawn. They expire sooner than the rest of
  // the snapshot, which means a cache can be perfectly good for routes and stops while its bus
  // docs have already been thrown away - see the boot effect below.
  //
  // Deliberately does NOT touch lastUpdated. The admin ping compares the server's version against
  // it to decide whether routes and stops are out of date, and bumping it here would make a
  // routes change published in the meantime look like something we had already fetched.
  const fetchBusDocs = useCallback(async () => {
    try {
      //FromServer for the same reason as above - an empty answer here would wipe the bus docs
      const busesSnap = await getDocsFromServer(collection(db, "buses"))
      const b: any[] = []
      busesSnap.forEach((doc) => b.push({ id: doc.id, ...doc.data() }))
      setBusDocs(b)
    } catch (error) {
      console.log('could not refresh bus docs:', error)
    }
  }, [])

  // 2. Initial Boot: Load from cache instantly, then fetch quietly if cache is old
  useEffect(() => {
    let cancelled = false

    async function load() {
      //the copy saved under the old key is never read again - drop it rather than leave a few
      //hundred kilobytes sitting on the phone
      AsyncStorage.removeItem('transitSnapshot.v2').catch(() => {})
      try {
        const cached = await AsyncStorage.getItem(CACHE_KEY)
        let isCacheValid = false
        let needsBusDocs = false

        if (cached && !cancelled) {
          const { routes: r, stops: s, buses: b, poles: p, savedAt } = JSON.parse(cached)
          setRoutes(r ?? [])
          setAllStops(s ?? [])
          setPoles(p ?? [])
          // Between 6 and 24 hours old the cache counts as valid (so nothing is fetched below) but
          // the bus docs are dropped here. That left the app opening with no bus docs and nothing
          // to refill them until someone pressed refresh. Flag it so they are fetched below.
          const busDocsFresh = !!savedAt && Date.now() - savedAt < BUS_DOCS_MAX_AGE_MS
          needsBusDocs = !busDocsFresh
          setBusDocs(busDocsFresh ? (b ?? []) : [])
          setLastUpdated(savedAt ?? null)
          setLoading(false) // UI paints instantly from offline memory!

          // Cache is considered valid if it's less than a week old - see CACHE_STALE_MS
          if (savedAt && (Date.now() - savedAt < CACHE_STALE_MS)) {
            isCacheValid = true
          }
        }

        // If no cache or old cache, fetch fresh data quietly in the background
        if (!isCacheValid && !cancelled) {
           await fetchFromFirestore()
        } else if (needsBusDocs && !cancelled) {
          // routes and stops are fine; only the small buses collection needs re-reading
          await fetchBusDocs()
        }
      } catch (error) {
        //a failed fetch lands here too, now that offline really fails. with a copy already on
        //screen that is fine - it stays, marked as possibly out of date. only with no copy at all
        //is it worth one more try, and that one must not throw, or loading never ends and the
        //app sits on a spinner
        console.log('could not load transit data:', error)
        if (!cancelled) {
          try {
            await fetchFromFirestore()
          } catch {
            setIsStale(true)
          }
        }
      }

      if (!cancelled) setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [fetchFromFirestore, fetchBusDocs])


  //whether the listener below has answered at all since the app opened. outlives its resubscribes,
  //which happen after every fetch
  const heardVersionRef = useRef(false)

  // 3. The Ping Listener: 1 document read replacing 200+ collection reads
  useEffect(() => {
    // Wait until initial load finishes before listening
    if (loading || !lastUpdated) return

    //the pending fetch, while changes are still coming in - see UPDATE_SETTLE_MS
    let settle: ReturnType<typeof setTimeout> | null = null

    const unsub = onSnapshot(doc(db, "system", "transitVersion"), (snapshot) => {
      if (!snapshot.exists()) return

      const serverVersion = snapshot.data().lastUpdated?.toMillis() || 0
      //a fare edit moves only faresUpdated, so it never sets off the route and stop re-read below
      setFaresVersion(snapshot.data().faresUpdated?.toMillis() || null)
      //the same for the contact details on the info page and settings
      setContactVersion(snapshot.data().contactUpdated?.toMillis() || null)
      
      const firstAnswer = !heardVersionRef.current
      heardVersionRef.current = true

      // If the admin dashboard poked this document, its timestamp will be newer than our cache
      if (serverVersion > lastUpdated) {
        const fetchNow = () => {
          settle = null
          console.log("Admin update detected. fetching fresh routes...")
          //only once it has really arrived, so the notice never claims an update the rider lacks
          refresh().then((ok) => { if (ok) setFreshFromAdminAt(Date.now()) })
        }
        //newer already when the app opens: the change happened while the phone was away, so there
        //is nothing to wait for. fetched straight away, as before
        if (firstAnswer) { fetchNow(); return }
        //a change while the app is open waits until the dashboard has gone quiet for a minute. each
        //new change restarts the wait, so a run of saves is fetched once, at the end
        if (settle) clearTimeout(settle)
        settle = setTimeout(fetchNow, UPDATE_SETTLE_MS)
      }
    }, (err) => {
      console.log("System ping listener error:", err)
    })

    return () => {
      if (settle) clearTimeout(settle)
      unsub()
    }
  }, [loading, lastUpdated, refresh])

  // 4. Sync updates back to cache so the next boot is always fast
  useEffect(() => {
    if (loading || !routes.length) return
    const savedAt = lastUpdated ?? Date.now()
    AsyncStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ routes, stops: allStops, buses: busDocs, poles, savedAt })
    ).catch(error => console.log('could not write transit cache:', error))
  }, [routes, allStops, busDocs, poles, loading, lastUpdated])

  return (
    <TransitDataContext.Provider value={{ routes, allStops, busDocs, poles, loading, lastUpdated, isStale, freshFromAdminAt, updateNoticeShownFor, markUpdateNoticeShown: setUpdateNoticeShownFor, faresVersion, contactVersion, refresh }}>
      {children}
    </TransitDataContext.Provider>
  )
}

export const useTransitData = () => useContext(TransitDataContext)