//the web version of the phone's trip location task. on the phone this is a background task that
//keeps fixes coming with the screen off; a browser tab cannot run in the background like that, so
//here it is a plain position watch that runs while the page is open. same exports as the phone
//file, so the trip screen copied from the phone app uses it unchanged

export const TRIP_LOCATION_TASK = 'hctgo-trip-location'

//accuracy and speed travel with the position because the trip screen needs them: the arrival
//radius widens to whatever accuracy the device reports, and boarding is inferred from sustained speed
export type TripFix = {
  coords: number[]
  accuracy: number | null
  speed: number | null
}

type Listener = (fix: TripFix) => void

const listeners = new Set<Listener>()
let lastKnown: TripFix | null = null
let watchId: number | null = null

//replaying the last fix on subscribe means a screen that mounts mid-trip doesn't sit blank
export const subscribeToTripLocation = (listener: Listener) => {
  listeners.add(listener)
  if (lastKnown) listener(lastKnown)
  return () => { listeners.delete(listener) }
}

export const startTripLocationUpdates = async () => {
  if (!navigator.geolocation) return false
  if (watchId !== null) return true

  return new Promise<boolean>((resolve) => {
    let answered = false
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!answered) { answered = true; resolve(true) }
        lastKnown = {
          coords: [pos.coords.latitude, pos.coords.longitude],
          accuracy: pos.coords.accuracy ?? null,
          speed: pos.coords.speed ?? null,
        }
        for (const listener of listeners) listener(lastKnown)
      },
      //permission refused: the trip still shows, it just cannot follow the rider
      () => {
        if (!answered) { answered = true; resolve(false) }
      },
      { enableHighAccuracy: true, maximumAge: 2000 },
    )
  })
}

export const stopTripLocationUpdates = async () => {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId)
  watchId = null
  //otherwise the next trip replays a stale fix from the previous one on its first subscribe
  lastKnown = null
}
