import { samePole } from './stopRoutes'

//favourites are saved by pole, the place a rider stands, so a stop starred on green is starred on
//orange too. they used to be saved by stop document, which belongs to one route only, so profiles
//from before still hold those ids until they are moved over (see oldFavorites)

//what is written to the profile for a stop. a stop not given a pole yet is saved by its own id
export const favoriteKey = (stop) => stop.poleId || stop.id

//a stop at a saved favourite, whichever of the two kinds of id it was saved with
const stopFor = (saved, allStops) => allStops.find((s) => s.poleId === saved || s.id === saved)

//one entry per pole, in the order they were saved: { key, stop, savedAs }. savedAs is every id in
//the profile that means this pole, since the same corner could be starred once per route before.
//an id whose stop is gone is left out, but stays in the profile in case the stop comes back
export const favoritePoles = (saved, allStops) => {
  const poles = []
  for (const id of saved ?? []) {
    const stop = stopFor(id, allStops)
    if (!stop) continue
    const same = poles.find((p) => samePole(p.stop, stop))
    if (same) same.savedAs.push(id)
    else poles.push({ key: favoriteKey(stop), stop, savedAs: [id] })
  }
  return poles
}

//the ids saved by stop that can now be saved by pole, and the poles to put in their place
export const oldFavorites = (saved, allStops) => {
  const remove = []
  const add = new Set()
  for (const id of saved ?? []) {
    const stop = stopFor(id, allStops)
    if (!stop || favoriteKey(stop) === id) continue
    remove.push(id)
    add.add(favoriteKey(stop))
  }
  return { remove, add: [...add] }
}
