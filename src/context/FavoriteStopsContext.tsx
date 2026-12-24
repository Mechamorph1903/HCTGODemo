import { createContext, useContext, useEffect, useMemo } from 'react'
import { useAuthContext } from './AuthContext'
import { useTransitData } from './TransitDataContext'
import { favoriteKey, favoritePoles, oldFavorites } from '@/utils/favoriteStops'
import { samePole } from '@/utils/stopRoutes'

//the rider's favourite stops, by pole. the profile holds the ids and the transit data says which
//pole each one is, so this sits under both and every star in the app reads from here
type FavoritePole = { key: string, stop: any, savedAs: string[] }
type FavoriteStops = {
  favorites: FavoritePole[]
  //both take any route's stop at the pole
  isFavorite: (stopId: string) => boolean
  toggleFavorite: (stopId: string) => Promise<void>
}

const FavoriteStopsContext = createContext<FavoriteStops>({} as FavoriteStops)

export function FavoriteStopsProvider({ children }: { children: React.ReactNode }) {
  const { profile, changeFavorites } = useAuthContext()
  const { allStops } = useTransitData()
  const saved = profile?.favoriteStops

  //moves favourites saved by stop over to their poles, once per profile. until it lands, and if it
  //never does, the old ids are still understood, so nothing goes missing on screen
  useEffect(() => {
    const { remove, add } = oldFavorites(saved, allStops)
    if (!remove.length) return
    changeFavorites({ remove, add }).catch((err: any) => console.log('favourites: could not move to poles', err))
  }, [saved, allStops])

  const value = useMemo(() => {
    const favorites: FavoritePole[] = favoritePoles(saved, allStops)
    const stopById = (stopId: string) => allStops.find((s: any) => s.id === stopId)
    const favoriteAt = (stop: any) => favorites.find((f) => samePole(f.stop, stop))

    return {
      favorites,
      isFavorite: (stopId: string) => !!favoriteAt(stopById(stopId)),
      toggleFavorite: async (stopId: string) => {
        const stop = stopById(stopId)
        if (!stop) return
        const existing = favoriteAt(stop)
        await changeFavorites(existing
          ? { remove: existing.savedAs, add: [] }
          : { remove: [], add: [favoriteKey(stop)] })
      },
    }
  }, [saved, allStops, changeFavorites])

  return <FavoriteStopsContext.Provider value={value}>{children}</FavoriteStopsContext.Provider>
}

export const useFavoriteStops = () => useContext(FavoriteStopsContext)
