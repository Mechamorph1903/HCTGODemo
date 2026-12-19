import { useSyncExternalStore } from 'react'

//whether a trip is running right now, for the parts of the app outside the trip screen.
//
//the trip screen keeps the trip itself; this only holds the yes or no, so the tab bar can turn the
//Trip tab red while the rider is on another tab and never forgets a trip is going. kept in the module
//rather than a context, because the tab bar sits above every screen and needs nothing else

let active = false
const listeners = new Set<() => void>()

export const setTripActive = (value: boolean) => {
  if (value === active) return
  active = value
  listeners.forEach(listener => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useTripActive = () => useSyncExternalStore(subscribe, () => active, () => false)
