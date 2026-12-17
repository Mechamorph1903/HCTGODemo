//the phone reads its version from app.json through expo-constants. the web build shows the
//version of the phone app it was copied from. vite.config.js points 'expo-constants' here
const Constants = {
  expoConfig: { version: '1.0.0', name: 'HCTGo', extra: {} as Record<string, any> },
}
export default Constants
