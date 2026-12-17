import { useState, useEffect } from 'react'
import { useColorScheme } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

export const useDarkMode = () => {
    const [preference, setPreference] = useState('system')
    const systemScheme = useColorScheme()

    useEffect(() => {
        AsyncStorage.getItem('hctgoTheme').then(v => { if (v) setPreference(v) })
    }, [])

    const isDark = preference === 'system' ? systemScheme === 'dark' : preference === 'dark'

    const setTheme = (value) => {
        setPreference(value)
        AsyncStorage.setItem('hctgoTheme', value)
    }

    return { preference, isDark, setTheme }
}
