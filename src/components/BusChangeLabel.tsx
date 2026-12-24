import { View, Text, StyleSheet } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { readableTextColor } from '@/utils/contrast'

type Bus = { name: string, color: string }

//the name of a stop where the rider changes buses, on the trip map, with the change under it: the bus
//they get off, an arrow, and the bus they get on, each on its own colour. a view rather than the map's
//own text like the other names, because map text cannot have a background
export default function BusChangeLabel({ name, from, to, isDark }: { name: string, from: Bus, to: Bus, isDark: boolean }) {
  return (
    <View
      style={styles.wrap}
      pointerEvents="none"
      accessible
      accessibilityLabel={`${name}, change from the ${from.name} bus to the ${to.name} bus`}
    >
      <Text
        style={[styles.name, { color: isDark ? '#F3F4F6' : '#111111', textShadowColor: isDark ? '#000000' : '#ffffff' }]}
        numberOfLines={2}
      >
        {name}
      </Text>
      <View style={styles.change}>
        <Tag bus={from} />
        <View style={styles.arrow}>
          <SymbolView name={{ ios: 'arrow.right', android: 'arrow_forward' }} tintColor="#111111" size={12} />
        </View>
        <Tag bus={to} />
      </View>
    </View>
  )
}

function Tag({ bus }: { bus: Bus }) {
  return (
    <View style={[styles.tag, { backgroundColor: bus.color }]}>
      <Text style={[styles.tagText, { color: readableTextColor(bus.color, '#ffffff') }]} numberOfLines={1}>{bus.name}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  //the space at the top clears the stop's own marker, which the label hangs from
  wrap: { alignItems: 'center', paddingTop: 11, maxWidth: 170 },
  name: { fontSize: 12, fontWeight: '700', textAlign: 'center', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 4 },
  //one white strip behind the lot, so the arrow and a colour close to the map's both stand out
  change: { flexDirection: 'row', alignItems: 'center', marginTop: 3, padding: 2, borderRadius: 7, backgroundColor: '#ffffff' },
  arrow: { paddingHorizontal: 3 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  tagText: { fontSize: 11, fontWeight: '800' },
})
