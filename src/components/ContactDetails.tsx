import { View, Text, Pressable, StyleSheet, Linking, Platform } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import { SOCIAL_NAMES } from '@/utils/contactStore'
import type { Contact } from '@/hooks/useContact'

//HCT's contact details and links as tappable rows, shared by the info page and settings. what is in
//them is set on the dashboard's Info page; a detail left blank there is simply not shown

//the site the app has always pointed riders to, for when the dashboard has no websites set yet
const FALLBACK_SITE = { label: 'Hub City Transit', url: 'https://hubcitytransit.com' }

//a web address as typed, without the https:// in front, for the line under a link's name
const shortUrl = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

//the address opened in the phone's own maps app
const mapsUrl = (address: string) => {
  const q = encodeURIComponent(address)
  return Platform.OS === 'ios' ? `http://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`
}

function Row({ icon, title, sub, onPress, hint }: {
  icon: { ios: string, android: string }, title: string, sub: string, onPress: () => void, hint: string
}) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint={hint}
      onPress={onPress}
      style={[styles.row, { borderBottomColor: theme.border }]}
    >
      <SymbolView name={icon as any} tintColor="#3B82F6" size={20} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.sub, { color: theme.textMuted }]}>{sub}</Text>
      </View>
      <SymbolView name={{ ios: 'arrow.up.right', android: 'open_in_new' }} tintColor={theme.textMuted} size={16} />
    </Pressable>
  )
}

//phone, email and address. nothing at all while the details are still loading or none are set
export function ContactRows({ contact }: { contact: Contact | null }) {
  const theme = useTheme()
  if (!contact) return null
  if (!contact.phone && !contact.email && !contact.address) {
    return <Text style={[styles.empty, { color: theme.textMuted }]}>Contact details are not available right now.</Text>
  }
  return (
    <View>
      {!!contact.phone && (
        <Row
          icon={{ ios: 'phone.fill', android: 'call' }}
          title="Call HCT"
          sub={contact.phone}
          hint="Opens your phone app to call"
          onPress={() => Linking.openURL(`tel:${contact.phone.replace(/[^\d+]/g, '')}`)}
        />
      )}
      {!!contact.email && (
        <Row
          icon={{ ios: 'envelope.fill', android: 'mail' }}
          title="Email HCT"
          sub={contact.email}
          hint="Opens your email app"
          onPress={() => Linking.openURL(`mailto:${contact.email}`)}
        />
      )}
      {!!contact.address && (
        <Row
          icon={{ ios: 'mappin.and.ellipse', android: 'location_on' }}
          title="Visit"
          sub={contact.address}
          hint="Opens the address in your maps app"
          onPress={() => Linking.openURL(mapsUrl(contact.address))}
        />
      )}
    </View>
  )
}

//websites, then social pages
export function LinkRows({ contact }: { contact: Contact | null }) {
  if (!contact) return null
  const sites = contact.links.length ? contact.links : [FALLBACK_SITE]
  return (
    <View>
      {sites.map((site) => (
        <Row
          key={site.url}
          icon={{ ios: 'globe', android: 'language' }}
          title={site.label || shortUrl(site.url)}
          sub={shortUrl(site.url)}
          hint="Opens the website"
          onPress={() => Linking.openURL(site.url)}
        />
      ))}
      {contact.socials.map((social) => (
        <Row
          key={social.url}
          icon={{ ios: 'bubble.left.and.bubble.right.fill', android: 'forum' }}
          title={(SOCIAL_NAMES as Record<string, string>)[social.platform] ?? 'Social'}
          sub={shortUrl(social.url)}
          hint="Opens HCT's page"
          onPress={() => Linking.openURL(social.url)}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13, marginTop: 2 },
  empty: { fontSize: 14, lineHeight: 20, paddingVertical: 10 },
})
