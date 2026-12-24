import { createContext, useContext } from 'react'
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context'

//the phone's real insets, for anything drawn over the whole screen, such as the full screen photo.
//
//while service is halted useSafeAreaInsets says 0 at the top, because the halt banner already fills
//the space under the clock (see ServiceHaltFrame). something that covers the banner as well has
//nothing above it, and with that 0 its close button sat behind the battery
export const WindowInsetsContext = createContext<EdgeInsets | null>(null)

export const useWindowInsets = () => {
  const insets = useSafeAreaInsets()
  return useContext(WindowInsetsContext) ?? insets
}
