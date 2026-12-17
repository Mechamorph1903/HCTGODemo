//over-the-air updates are a phone thing; a web page is always the latest deploy. settings reads
//isEnabled to label which bundle is running. vite.config.js points 'expo-updates' here
export const isEnabled = false
export const useUpdates = () => ({ currentlyRunning: { isEmbeddedLaunch: true, createdAt: null } })
