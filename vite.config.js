import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'

const src = (path) => fileURLToPath(new URL(`./src/${path}`, import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [
      react(),
    ],
    resolve: {
      //the phone app keeps a few web-only files beside their native ones (use-color-scheme.web.ts)
      extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.json'],
      //the screens in src/app are the phone app's own. these point the phone-only modules they
      //import at web stand-ins in src/web, so the screens themselves need no changes
      alias: [
        //the same '@/...' imports the phone app uses
        { find: /^@\//, replacement: src('./') },
        { find: /^react-native$/, replacement: src('web/react-native.ts') },
        { find: /^@rnmapbox\/maps$/, replacement: src('web/rnmapbox.tsx') },
        { find: /^expo-router$/, replacement: src('web/expo-router.tsx') },
        { find: /^expo-symbols$/, replacement: src('web/expo-symbols.tsx') },
        { find: /^expo-location$/, replacement: src('web/expo-location.ts') },
        { find: /^expo-constants$/, replacement: src('web/expo-constants.ts') },
        { find: /^expo-updates$/, replacement: src('web/expo-updates.ts') },
        { find: /^expo-image$/, replacement: src('web/expo-image.tsx') },
        { find: /^expo-font$/, replacement: src('web/expo-font.ts') },
        { find: /^@expo-google-fonts\/.+$/, replacement: src('web/fonts.ts') },
        { find: /^react-native-safe-area-context$/, replacement: src('web/safe-area.tsx') },
        { find: /^@react-native-community\/datetimepicker$/, replacement: src('web/datetimepicker.tsx') },
        //saved data goes to localStorage here instead of the phone's AsyncStorage
        { find: /^@react-native-async-storage\/async-storage$/, replacement: src('lib/asyncStorage.js') },
      ],
    },
    //navigation.js is shared with the phone app word for word and reads the token the expo way;
    //this swaps in the web's own variable at build time
    define: {
      'process.env.EXPO_PUBLIC_MAPBOX_TOKEN': JSON.stringify(env.VITE_MAPBOX_TOKEN ?? ''),
      'process.env.EXPO_PUBLIC_STORAGE_BUCKET': JSON.stringify(env.VITE_STORAGE_BUCKET ?? ''),
      //react native code checks this to tell a development build from a release one
      __DEV__: JSON.stringify(mode !== 'production'),
    },
  }
})
