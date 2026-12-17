//a browser page has no notch or home indicator to keep clear of, so every inset is zero.
//ServiceHaltFrame provides its own insets through the context when a halt banner takes the top.
//vite.config.js points 'react-native-safe-area-context' here
import { createContext, useContext } from 'react'
import { View } from 'react-native'

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 }

export const SafeAreaInsetsContext = createContext(ZERO)
export const useSafeAreaInsets = () => useContext(SafeAreaInsetsContext) ?? ZERO
export const SafeAreaProvider = ({ children }: any) => children
export const SafeAreaView = (props: any) => <View {...props} />
