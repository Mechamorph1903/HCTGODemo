import { useState } from 'react'
import { View, Text, Pressable, Image, StyleSheet } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import { POLE_FEATURES } from '@/constants/poleFeatures'
import transferStopIcon from '@/assets/images/transfer-stop.png'

//the key to everything drawn on a map and shown about a stop, folded under a "Legend" toggle so it
//costs one line until asked for. shared by the home map and the route page, so the two never explain
//the same marker two different ways.
//
//every sample is drawn the way the map draws it (see the layers in (tabs)/index.tsx and
//route/[route].tsx): a change to a marker there wants the matching change here.

//the home map shows every route, so its samples use HCT blue; the route page passes its own colour
const DEFAULT_COLOR = '#2563EB'

//the phone bundler gives an imported png as an asset; the web build gives its address, which an
//Image only takes wrapped as a uri
const TRANSFER_ICON = typeof transferStopIcon === 'string' ? { uri: transferStopIcon } : transferStopIcon

export default function MapLegend({ routeColor, inset = 24 }: { routeColor?: string, inset?: number }) {
  const theme = useTheme()
  const color = routeColor ?? DEFAULT_COLOR
  const [open, setOpen] = useState(false)

  const Item = ({ sample, label }: { sample: React.ReactNode, label: string }) => (
    <View style={styles.item}>
      <View style={styles.sample}>{sample}</View>
      <Text style={[styles.text, { color: theme.text }]}>{label}</Text>
    </View>
  )

  return (
    <View>
      <View style={[styles.toggleRow, { paddingHorizontal: inset }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setOpen(v => !v)}
          accessibilityLabel="Legend"
          accessibilityState={{ expanded: open }}
          hitSlop={10}
          style={styles.toggle}
        >
          <Text style={{ color: theme.textSecondary, fontSize: 14 }}>Legend</Text>
          <SymbolView
            name={open ? { ios: 'minus', android: 'remove' } : { ios: 'plus', android: 'add' }}
            tintColor={theme.textSecondary}
            size={12}
          />
        </Pressable>
      </View>

      {open && (
        <View style={[styles.panel, { marginHorizontal: inset, backgroundColor: theme.backgroundElement }]}>
          <Text style={[styles.heading, { color: theme.textMuted }]}>On the map</Text>
          <Item
            label="Bus stop"
            sample={<View style={[styles.stopDot, { borderColor: color }]} />}
          />
          <Item
            label="Transfer stop: change to another route here"
            sample={<Image source={TRANSFER_ICON} style={{ width: 18, height: 18 }} accessibilityIgnoresInvertColors />}
          />
          <Item
            label="Stop skipped today, for a detour"
            sample={<View style={[styles.stopDot, { borderColor: '#94a3b8', backgroundColor: '#94a3b8', opacity: 0.5 }]} />}
          />
          {/* on the home map buses come in every route's colour, so the words say so */}
          <Item
            label={routeColor ? 'Bus, live' : "Bus, live, in its route's colour"}
            sample={<View style={[styles.busDot, { backgroundColor: color }]} />}
          />
          <Item
            label="You"
            sample={<View style={styles.youHalo}><View style={styles.youDot} /></View>}
          />

          <Text style={[styles.heading, { color: theme.textMuted, marginTop: 6 }]}>At a stop</Text>
          <Item
            label="Routes you can change to at this stop"
            sample={
              <View style={{ flexDirection: 'row', gap: 3 }}>
                <View style={[styles.smallDot, { backgroundColor: '#1D4ED8' }]} />
                <View style={[styles.smallDot, { backgroundColor: '#16A34A' }]} />
              </View>
            }
          />
          {POLE_FEATURES.map(f => (
            <Item
              key={f.key}
              label={f.label}
              sample={<SymbolView name={f.icon} tintColor={theme.textSecondary} size={14} />}
            />
          ))}
          <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
            Icons show what HCT has confirmed is at a stop. No icon can also mean it has not been checked yet.
          </Text>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  toggleRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 16 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  panel: { marginTop: -6, marginBottom: 16, padding: 14, borderRadius: 14, gap: 8 },
  heading: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  //wide enough for the widest sample, so every label starts at the same line
  sample: { width: 22, alignItems: 'center' },
  text: { fontSize: 13, flexShrink: 1 },
  //the map's stop dot: radius 4 with a 2 wide ring in the route's colour
  stopDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, backgroundColor: '#ffffff' },
  //the map's bus: radius 8 in the route's colour with a white ring
  busDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: '#ffffff' },
  //the blue dot the map draws for the rider's own position, with its pale halo - which is also what
  //tells it apart from a blue bus
  youHalo: { width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(59, 130, 246, 0.25)', alignItems: 'center', justifyContent: 'center' },
  youDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#ffffff', backgroundColor: '#3B82F6' },
  smallDot: { width: 8, height: 8, borderRadius: 4 },
})
