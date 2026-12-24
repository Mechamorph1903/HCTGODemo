import { useState } from 'react'
import { View, StyleSheet } from 'react-native'
import { Image } from 'expo-image'
import { SymbolView } from 'expo-symbols'
import { db } from '@/data/firebase'

//the circle beside a place in Explore: its logo if staff have uploaded one, otherwise the category's
//icon. a logo goes on white in either theme, since that is what most of them are drawn for.
//
//staff upload logos on the dashboard's Places page, which keeps only the path in Storage. each new
//upload is a new path, so the copy on the phone never goes out of date
const logoUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/${db.app.options.storageBucket}/o/${encodeURIComponent(path)}?alt=media`

type Props = { logo?: string | null, icon: any, color: string, background: string }

export default function PlaceIcon({ logo, icon, color, background }: Props) {
  //the path that would not load, with no signal or a logo since replaced. the icon stands in for it
  const [failed, setFailed] = useState<string | null>(null)

  if (logo && logo !== failed) {
    return (
      <View style={[styles.circle, styles.logoCircle]}>
        <Image
          source={{ uri: logoUrl(logo) }}
          style={styles.logo}
          contentFit="contain"
          cachePolicy="memory-disk"
          accessible={false}
          onError={() => setFailed(logo)}
        />
      </View>
    )
  }
  return (
    <View style={[styles.circle, { backgroundColor: background }]}>
      <SymbolView name={icon} tintColor={color} size={22} />
    </View>
  )
}

const styles = StyleSheet.create({
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  logoCircle: { backgroundColor: '#ffffff', borderWidth: StyleSheet.hairlineWidth, borderColor: '#d4d4d8' },
  logo: { width: 30, height: 30 },
})
