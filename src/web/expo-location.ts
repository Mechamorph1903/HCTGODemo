//expo-location on the phone, the browser's geolocation here. the browser asks the rider for
//permission itself the first time a position is requested. vite.config.js points 'expo-location' here
export const Accuracy = { Lowest: 1, Low: 2, Balanced: 3, High: 4, Highest: 5, BestForNavigation: 6 }

export type LocationObject = { coords: GeolocationCoordinates, timestamp: number }
export type LocationSubscription = { remove: () => void }

const toObject = (pos: GeolocationPosition): LocationObject => ({ coords: pos.coords, timestamp: pos.timestamp })

let lastKnown: LocationObject | null = null

const permissionStatus = async () => {
  if (!navigator.geolocation) return 'denied'
  try {
    const result = await navigator.permissions?.query({ name: 'geolocation' as PermissionName })
    if (result?.state === 'granted') return 'granted'
    if (result?.state === 'denied') return 'denied'
  } catch {
    //some browsers cannot be asked; treat it as askable
  }
  return 'undetermined'
}

export async function getForegroundPermissionsAsync() {
  const status = await permissionStatus()
  return { status, granted: status === 'granted', canAskAgain: status !== 'denied' }
}

//the browser only asks when a position is actually requested, so asking means requesting one
export async function requestForegroundPermissionsAsync() {
  try {
    await getCurrentPositionAsync()
    return { status: 'granted', granted: true, canAskAgain: true }
  } catch {
    return { status: 'denied', granted: false, canAskAgain: false }
  }
}

export function getCurrentPositionAsync(options: any = {}): Promise<LocationObject> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is not available in this browser'))
    navigator.geolocation.getCurrentPosition(
      (pos) => { lastKnown = toObject(pos); resolve(lastKnown) },
      reject,
      { enableHighAccuracy: (options.accuracy ?? Accuracy.Balanced) >= Accuracy.High, timeout: 15000, maximumAge: 10000 },
    )
  })
}

export async function getLastKnownPositionAsync() {
  return lastKnown
}

export async function watchPositionAsync(options: any, callback: (location: LocationObject) => void): Promise<LocationSubscription> {
  if (!navigator.geolocation) return { remove: () => {} }
  const id = navigator.geolocation.watchPosition(
    (pos) => { lastKnown = toObject(pos); callback(lastKnown) },
    () => {},
    { enableHighAccuracy: (options?.accuracy ?? Accuracy.Balanced) >= Accuracy.High, maximumAge: 5000 },
  )
  return { remove: () => navigator.geolocation.clearWatch(id) }
}

//turning coordinates into a street address needs a geocoding service the browser does not have.
//the search screen treats an empty answer as "no address" and plans from the coordinates
export async function reverseGeocodeAsync(): Promise<any[]> {
  return []
}

export async function hasServicesEnabledAsync() {
  return !!navigator.geolocation
}
