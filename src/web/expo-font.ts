//useFonts for the web: each font in the map is loaded with the browser's FontFace api under the
//same name the phone registers it as, so fontFamily: 'Condiment_400Regular' works unchanged.
//vite.config.js points 'expo-font' here, and the @expo-google-fonts packages at web/fonts.ts
import { useEffect, useState } from 'react'

export function useFonts(map: Record<string, string>): [boolean, Error | null] {
  const [state, setState] = useState<[boolean, Error | null]>([false, null])
  useEffect(() => {
    let cancelled = false
    Promise.all(Object.entries(map).map(async ([family, url]) => {
      const face = new FontFace(family, `url(${url})`)
      await face.load()
      document.fonts.add(face)
    }))
      .then(() => { if (!cancelled) setState([true, null]) })
      .catch((error) => { if (!cancelled) setState([false, error]) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return state
}
