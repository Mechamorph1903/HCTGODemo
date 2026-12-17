import { createContext, useContext } from 'react'
import { useDarkMode } from '../hooks/useDarkMode.js'

//useDarkMode is a .js file, so typescript infers nothing from it. describing the shape here is
//what stops every consumer erroring with "property does not exist on type 'null'" —
//createContext(null) makes the context type literally null, so every read is a type error
type ThemeValue = {
  //'system' follows the phone, the other two override it
  preference: 'system' | 'light' | 'dark'
  isDark: boolean
  setTheme: (value: 'system' | 'light' | 'dark') => void
}

const ThemeContext = createContext<ThemeValue>({} as ThemeValue)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const theme = useDarkMode()
    return <ThemeContext.Provider value={theme as ThemeValue}>{children}</ThemeContext.Provider>
}

export function useThemeContext() {
    return useContext(ThemeContext)
}
