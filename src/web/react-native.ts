//the phone app's screens import from 'react-native'. on the web that is react-native-web, which
//draws the same View, Text, Pressable and ScrollView with html. vite.config.js points
//'react-native' here rather than at react-native-web directly so the few things react-native-web
//leaves as no-ops can be filled in
export * from 'react-native-web'
//react-native-web's Alert does nothing, and the app asks before removing home or work with one
export { Alert } from './alert'
