import { useMemo, useState } from 'react'
import { View, Text, Pressable, StyleSheet, Linking } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import { useStatus } from '@/hooks/use-status'
import { eventReach, Reach } from '@/utils/eventReach'
import { minutesToClockString } from '@/utils/schedule'

// What's on in Hattiesburg, as a calendar: the weeks the event sync covers, a dot under every day
// with something on, and that day's events listed in full underneath. A strip of cards showed a
// few titles at a time; a calendar shows the shape of the fortnight at once - which days are
// busy, which are quiet - and leaves room below for the details a card had to cut.
//
// The dot is coloured by the best way a bus can get you to that day's events, so "is there
// anything I can actually get to on Thursday" reads before any tapping.

type Props = {
  events: any[]
  servedStops: any[]
  firstBusMin: number
  lastBusMin: number
  //an event with a place on the map: plan a trip to it
  onPlanTrip: (event: any) => void
}

const DAY_MS = 24 * 60 * 60 * 1000
//how far ahead the calendar reaches, the same two weeks the sync keeps
const DAYS_AHEAD = 13
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

//a calendar date as YYYY-MM-DD in the phone's own time, the form the events carry
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fromYmd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }

//best first, so a day's dot shows the most useful answer among its events
const REACH_ORDER: Reach['kind'][] = ['both', 'there', 'unknown', 'none']

export default function EventCalendar({ events, servedStops, firstBusMin, lastBusMin, onPlanTrip }: Props) {
  const theme = useTheme()
  const status = useStatus()
  const toneOf = (kind: Reach['kind']) =>
    kind === 'both' ? status.successText : kind === 'there' ? status.warningText : theme.textMuted

  const now = new Date()
  const today = ymd(now)
  const lastDay = ymd(new Date(now.getTime() + DAYS_AHEAD * DAY_MS))

  //every event worth showing, with its bus answer worked out once, grouped by the day it is on.
  //a multi-day event appears on each of its days, since it is on on each of them
  const byDay = useMemo(() => {
    const nowMin = now.getHours() * 60 + now.getMinutes()
    const groups: Record<string, { event: any, reach: Reach }[]> = {}
    for (const event of events) {
      //over already
      if (event.endDate < today || (event.endDate === today && !event.allDay && event.endMin <= nowMin)) continue
      const reach = eventReach(event, servedStops, firstBusMin, lastBusMin)
      for (let d = fromYmd(event.date > today ? event.date : today); ymd(d) <= event.endDate && ymd(d) <= lastDay; d = new Date(d.getTime() + DAY_MS)) {
        ;(groups[ymd(d)] ??= []).push({ event, reach })
      }
    }
    for (const list of Object.values(groups)) {
      list.sort((a, b) => Number(b.event.allDay) - Number(a.event.allDay) || a.event.startMin - b.event.startMin)
    }
    return groups
  }, [events, servedStops, firstBusMin, lastBusMin, today])

  //opens on today if anything is on, otherwise the next day that has something
  const firstBusy = Object.keys(byDay).sort()[0] ?? today
  const [picked, setPicked] = useState<string | null>(null)
  //a day shows its first event until the rider asks for the rest, so the places directory below is
  //still in reach. remembered per day, so picking another day starts short again
  const [showAllOn, setShowAllOn] = useState<string | null>(null)
  //one event open at a time, the same way a stop's times open on a route page
  const [openId, setOpenId] = useState<string | null>(null)
  const selected = picked && picked >= today ? picked : (byDay[today] ? today : firstBusy)

  //whole weeks, Sunday to Saturday, from this week to the one holding the last day
  const weeks = useMemo(() => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
    const rows: string[][] = []
    for (let d = start; ymd(d) <= lastDay || d.getDay() !== 0; d = new Date(d.getTime() + DAY_MS)) {
      if (d.getDay() === 0) rows.push([])
      rows[rows.length - 1].push(ymd(d))
    }
    return rows
  }, [today, lastDay])

  const dayEvents = byDay[selected] ?? []
  const showAll = showAllOn === selected
  const shownEvents = showAll ? dayEvents : dayEvents.slice(0, 1)
  const selectedDate = fromYmd(selected)
  const monthLabel = selectedDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <View style={styles.wrap}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: theme.text }]}>What&apos;s on</Text>
        <Text style={[styles.month, { color: theme.textMuted }]}>{monthLabel}</Text>
      </View>

      <View style={styles.grid}>
        <View style={styles.week}>
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={[styles.weekday, { color: theme.textMuted }]}>{w}</Text>
          ))}
        </View>

        {weeks.map((week, wi) => (
          <View key={wi} style={styles.week}>
            {week.map((day) => {
              const inRange = day >= today && day <= lastDay
              const list = byDay[day] ?? []
              const isSelected = day === selected
              const best = REACH_ORDER.find((kind) => list.some((item) => item.reach.kind === kind))
              const date = fromYmd(day)
              return (
                <Pressable
                  key={day}
                  disabled={!inRange}
                  onPress={() => setPicked(day)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected, disabled: !inRange }}
                  accessibilityLabel={`${date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, ${list.length ? `${list.length} ${list.length === 1 ? 'event' : 'events'}` : 'nothing listed'}`}
                  style={[styles.day, isSelected && { backgroundColor: theme.text }]}
                >
                  <Text style={[
                    styles.dayNumber,
                    { color: isSelected ? theme.background : inRange ? theme.text : theme.textMuted },
                    !inRange && styles.dayOut,
                    day === today && !isSelected && styles.today,
                  ]}>
                    {date.getDate()}
                  </Text>
                  {/* one dot for a day with events, in the colour of the best bus answer among them */}
                  <View style={[styles.dot, { backgroundColor: best ? (isSelected ? theme.background : toneOf(best)) : 'transparent' }]} />
                </Pressable>
              )
            })}
          </View>
        ))}
      </View>

      {/* the picked day, in full */}
      <Text style={[styles.dayHeading, { color: theme.text }]}>
        {selected === today ? 'Today' : selectedDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
      </Text>

      {dayEvents.length === 0 && (
        <Text style={[styles.empty, { color: theme.textMuted }]}>Nothing listed for this day.</Text>
      )}

      {shownEvents.map(({ event, reach }) => {
        const tone = toneOf(reach.kind)
        const multiDay = event.endDate !== event.date
        const time = event.allDay || multiDay
          ? (multiDay ? `Until ${fromYmd(event.endDate).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}` : 'All day')
          : `${minutesToClockString(event.startMin)}${event.endMin > event.startMin ? ` – ${minutesToClockString(event.endMin)}` : ''}`
        const isOpen = openId === event.id
        return (
          <View key={event.id} style={[styles.event, { borderBottomColor: theme.border }]}>
            <Pressable
              onPress={() => setOpenId(isOpen ? null : event.id)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${time}, ${event.title}. ${reach.label}`}
              accessibilityHint={isOpen ? 'Hides the details' : 'Shows the details'}
              style={styles.eventHead}
            >
              <View style={styles.eventHeadText}>
                <Text style={[styles.eventTime, { color: theme.textSecondary }]}>{time}</Text>
                <Text style={[styles.eventTitle, { color: theme.text }]} numberOfLines={isOpen ? undefined : 2}>{event.title}</Text>
                <View style={[styles.reachTag, { borderColor: tone }]}>
                  <Text style={[styles.reachText, { color: tone }]}>{reach.label}</Text>
                </View>
              </View>
              {/* the same plus and minus a stop uses on the route page to open its times */}
              <View style={[styles.expandBtn, { borderColor: theme.border }]}>
                <SymbolView name={isOpen ? { ios: 'minus', android: 'remove' } : { ios: 'plus', android: 'add' }} tintColor={theme.text} size={12} />
              </View>
            </Pressable>

            {isOpen && (
              <View style={styles.eventBody}>
                {!!event.venue && (
                  <View style={styles.venueRow}>
                    <SymbolView name={{ ios: 'mappin.and.ellipse', android: 'location_on' }} tintColor={theme.textMuted} size={13} />
                    <Text style={[styles.venue, { color: theme.textSecondary }]}>
                      {event.venue}{event.address && event.address !== event.venue ? ` · ${event.address}` : ''}
                    </Text>
                  </View>
                )}
                {!!event.summary && (
                  <Text style={[styles.summary, { color: theme.textSecondary }]}>{event.summary}</Text>
                )}
                {!!event.cost && <Text style={[styles.cost, { color: theme.textSecondary }]}>{event.cost}</Text>}

                <View style={styles.actions}>
                  {!!event.coords && (
                    <Pressable
                      onPress={() => onPlanTrip(event)}
                      accessibilityRole="button"
                      accessibilityLabel={`Plan a trip to ${event.venue || event.title}`}
                      style={[styles.planBtn, { backgroundColor: theme.text }]}
                    >
                      <SymbolView name={{ ios: 'bus.fill', android: 'directions_bus' }} tintColor={theme.background} size={14} />
                      <Text style={[styles.planText, { color: theme.background }]}>Plan a trip</Text>
                    </Pressable>
                  )}
                  {!!event.url && (
                    <Pressable onPress={() => Linking.openURL(event.url)} hitSlop={8} accessibilityRole="link" accessibilityLabel={`Details for ${event.title}`}>
                      <Text style={[styles.details, { color: theme.text }]}>Details</Text>
                    </Pressable>
                  )}
                  {/* credit to the calendar it came from */}
                  <Text style={[styles.source, { color: theme.textMuted }]} numberOfLines={1}>via {event.sourceName}</Text>
                </View>
              </View>
            )}
          </View>
        )
      })}

      {dayEvents.length > 1 && (
        <Pressable
          onPress={() => setShowAllOn(showAll ? null : selected)}
          accessibilityRole="button"
          style={styles.seeMore}
        >
          <Text style={[styles.seeMoreText, { color: theme.text }]}>
            {showAll ? 'Show less' : `See all ${dayEvents.length} events`}
          </Text>
          <SymbolView name={showAll ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }} tintColor={theme.textMuted} size={14} />
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 24, marginTop: 8, marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontSize: 18, fontWeight: '700' },
  month: { fontSize: 13, fontWeight: '600' },

  grid: { gap: 2 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', paddingBottom: 4 },
  day: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 10, gap: 3 },
  dayNumber: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dayOut: { opacity: 0.35 },
  today: { textDecorationLine: 'underline', fontWeight: '800' },
  dot: { width: 5, height: 5, borderRadius: 2.5 },

  dayHeading: { fontSize: 16, fontWeight: '700', marginTop: 16, marginBottom: 4 },
  empty: { fontSize: 14, paddingVertical: 10 },

  event: { borderBottomWidth: StyleSheet.hairlineWidth },
  eventHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  eventHeadText: { flex: 1, gap: 4 },
  expandBtn: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  eventBody: { gap: 6, paddingBottom: 14 },
  seeMore: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12 },
  seeMoreText: { fontSize: 13.5, fontWeight: '700' },
  eventTime: { fontSize: 12.5, fontWeight: '700' },
  eventTitle: { fontSize: 16, fontWeight: '600', lineHeight: 21 },
  venueRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  venue: { flex: 1, fontSize: 13, lineHeight: 18 },
  summary: { fontSize: 13.5, lineHeight: 19 },
  reachTag: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, marginTop: 2 },
  reachText: { fontSize: 11.5, fontWeight: '700' },
  cost: { fontSize: 12.5, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 4 },
  planBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  planText: { fontSize: 13, fontWeight: '700' },
  details: { fontSize: 13, fontWeight: '700' },
  source: { flex: 1, textAlign: 'right', fontSize: 11 },
})
