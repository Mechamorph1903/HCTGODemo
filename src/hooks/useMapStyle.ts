import { useThemeContext } from '@/context/ThemeContext'

//mapbox's own dark basemap rather than a filter or overlay on the light one. inverting the
//streets style would drag the route lines, stop markers and bus dots down with it, and those
//colours are the one thing on the map that has to stay true - a rider matches the line on
//screen to the colour on the side of the bus
export function useMapStyleURL() {
  const { isDark } = useThemeContext()
  return isDark
    ? 'mapbox://styles/mapbox/dark-v11'
    : 'mapbox://styles/mapbox/streets-v12'
}
