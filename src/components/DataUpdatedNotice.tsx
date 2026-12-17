import { useCallback, useEffect, useState } from 'react'
import { Text, Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useFocusEffect } from 'expo-router'
import { useTransitData } from '@/context/TransitDataContext'
import { useStatus } from '@/hooks/use-status'

//how long the notice stays before it tidies itself away. long enough to read, short enough that
//it is not still there the next time the rider looks. this was 8 seconds, which is too quick for
//someone who reads slowly or glanced away - and it can be dismissed sooner with a tap
const SHOW_MS = 15000
//an update the rider was not looking at a tab for, a few minutes ago, is no longer news
const NEWS_FOR_MS = 5 * 60 * 1000

//shown for a few seconds after dispatch changes routes, stops or buses and the app has already
//fetched the change. the data updates on its own either way - a delay or a suspended route must
//not wait for someone to tap - so this only says that it happened, because times and trip
//options moving under a rider with no explanation looks like the app misbehaving
//Home, Trip and Routes each carry one, and all three stay mounted behind the tab bar. so each only
//shows while its own tab is the one on screen, and the first to show marks the update as told for
//the whole app - the rider sees it once, wherever they are, rather than again on every tab
export default function DataUpdatedNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  const { freshFromAdminAt, updateNoticeShownFor, markUpdateNoticeShown } = useTransitData()
  const status = useStatus()
  const [visible, setVisible] = useState(false)
  const [focused, setFocused] = useState(false)

  useFocusEffect(useCallback(() => {
    setFocused(true)
    return () => setFocused(false)
  }, []))

  useEffect(() => {
    if (!focused || !freshFromAdminAt || updateNoticeShownFor === freshFromAdminAt) return
    if (Date.now() - freshFromAdminAt > NEWS_FOR_MS) return
    markUpdateNoticeShown(freshFromAdminAt)
    setVisible(true)
  }, [focused, freshFromAdminAt, updateNoticeShownFor, markUpdateNoticeShown])

  //its own effect, so marking the update as told above cannot cancel the timer that hides it
  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => setVisible(false), SHOW_MS)
    return () => clearTimeout(timer)
  }, [visible])

  if (!visible) return null

  return (
    <Pressable
      onPress={() => setVisible(false)}
      accessibilityRole="button"
      accessibilityLabel="Route information was just updated. Times shown include the change. Dismiss"
      accessibilityLiveRegion="polite"
      style={[styles.wrap, { backgroundColor: status.infoBg, borderColor: status.infoBorder }, style]}
    >
      <SymbolView name={{ ios: 'arrow.triangle.2.circlepath', android: 'sync' }} tintColor={status.infoText} size={15} />
      <Text style={[styles.text, { color: status.infoText }]}>Route information was just updated. Times shown include the change.</Text>
      <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={status.infoText} size={12} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  text: { flex: 1, fontSize: 12.5, fontWeight: '600' },
})
