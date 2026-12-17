import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  //shared word for word with the phone app, which reads its Mapbox token from process.env. on
  //the web, vite.config.js swaps that for VITE_MAPBOX_TOKEN at build time
  {
    files: ['src/utils/navigation.js'],
    languageOptions: { globals: { process: 'readonly' } },
  },
  {
    files: ['vite.config.js'],
    languageOptions: { globals: globals.node },
  },
])
