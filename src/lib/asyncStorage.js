//the phone app keeps its saved data in AsyncStorage. the browser has localStorage, which does the
//same job but answers straight away; this wraps it in the same promise shape so the utils copied
//from the phone app (fareStore, savedPlaces, walkTimeStore...) run here unchanged.
//vite.config.js points '@react-native-async-storage/async-storage' at this file
const store = typeof window !== 'undefined' ? window.localStorage : null

const AsyncStorage = {
  async getItem(key) {
    return store ? store.getItem(key) : null
  },
  async setItem(key, value) {
    store?.setItem(key, value)
  },
  async removeItem(key) {
    store?.removeItem(key)
  },
  async multiGet(keys) {
    return keys.map((key) => [key, store ? store.getItem(key) : null])
  },
  async multiSet(pairs) {
    pairs.forEach(([key, value]) => store?.setItem(key, value))
  },
  async multiRemove(keys) {
    keys.forEach((key) => store?.removeItem(key))
  },
  async getAllKeys() {
    return store ? Object.keys(store) : []
  },
  async clear() {
    store?.clear()
  },
}

export default AsyncStorage
