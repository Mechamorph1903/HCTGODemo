import { useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '@/hooks/use-theme'
import { routeLabel } from '@/utils/routeNames'
import { minutesToClockString } from '@/utils/schedule'
import { legTimes } from '@/utils/tripTimeline'

//a trip as one line down the page: where the rider is, at what time, and what carries them to
//the next point. the line is the route's colour on a bus and dotted on foot, so the shape of
//the journey reads before any of the words do. the same drawing is used before and during a
//trip, so what the rider agreed to is what they follow

type Rail = { colour: string, dotted?: boolean } | null

//screen readers get whole sentences. the page is laid out in columns, and read column by column
//it would come out as a time, then a dot, then a name with nothing joining them
const minutesSaid = (minutes: number) => {
  const m = Math.max(1, Math.round(minutes))
  return `${m} ${m === 1 ? 'minute' : 'minutes'}`
}
const sentence = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join('. ') + '.'

type Props = {
  option: any
  routeLookup: Record<string, any>
  originName: string
  destinationName: string
  //when the rider sets off, where that differs from the plan (see legTimes)
  leaveAtMin?: number
  //during a trip: the leg the rider is on, and how far through its list of stops or turns
  activeIndex?: number
  subProgress?: number
}

export default function TripItinerary({ option, routeLookup, originName, destinationName, leaveAtMin, activeIndex, subProgress = 0 }: Props) {
  const theme = useTheme()
  const [open, setOpen] = useState<number | null>(null)
  //the bus the rider is on opens by itself so stops can be crossed off as they go by. this
  //remembers if they closed it anyway
  const [closedRide, setClosedRide] = useState<number | null>(null)

  const segments: any[] = option?.segments ?? []
  if (!segments.length) return null

  const times = legTimes(option, leaveAtMin)
  const inTrip = activeIndex !== undefined
  const colourOf = (seg: any) => routeLookup[seg.mode]?.color ?? theme.textMuted

  //what the line looks like leaving a point towards this leg. a change between two stops is
  //part of the bus leg it leads to, but the rider is on foot for it
  const railInto = (seg: any): Rail => {
    if (!seg) return null
    if (seg.mode === 'walk' || (seg.transfer && !seg.transfer.sameStop)) return { colour: theme.textMuted, dotted: true }
    return { colour: colourOf(seg) }
  }
  //a stop the rider boards at takes the colour of the bus they are waiting for
  const boardingColour = (seg: any) => (seg && seg.mode !== 'walk' ? colourOf(seg) : undefined)
  const walkRail: Rail = { colour: theme.textMuted, dotted: true }

  return (
    <View>
      <Point
        time={minutesToClockString(times[0].start)}
        label={originName}
        below={railInto(segments[0])}
        spoken={sentence(inTrip && activeIndex > 0 && 'Done', `Leave ${originName === 'Current location' ? 'your current location' : originName} at ${minutesToClockString(times[0].start)}`)}
        hollow
        dim={inTrip && activeIndex > 0}
      />

      {segments.map((seg, i) => {
        const done = inTrip && i < activeIndex
        const current = inTrip && i === activeIndex
        const isLast = i === segments.length - 1
        const next = segments[i + 1]
        const onThisBus = current && seg.mode !== 'walk'
        const expanded = onThisBus ? closedRide !== i : open === i
        const toggle = () => (onThisBus ? setClosedRide(expanded ? i : null) : setOpen(expanded ? null : i))
        const status = done ? 'Done' : current ? 'You are here' : null

        if (seg.mode === 'walk') {
          const steps: any[] = seg.steps ?? []
          return (
            <View key={i} style={done && styles.done}>
              <Leg
                rail={walkRail}
                current={current}
                expanded={expanded}
                onPress={steps.length ? toggle : undefined}
                hint="Shows or hides the walking directions"
                spoken={sentence(status, `Walk ${minutesSaid(seg.minutes)}`, expanded && steps.map((step) => step.instruction).join('. '))}
              >
                <WalkTitle minutes={seg.minutes} />
                {expanded && (
                  <View style={styles.detail}>
                    {steps.map((step, j) => (
                      <Text key={j} style={[styles.detailText, { color: theme.textSecondary }, current && j < subProgress && styles.passed]}>
                        {step.instruction}{step.distance > 0 ? ` · ${step.distance}m` : ''}
                      </Text>
                    ))}
                  </View>
                )}
              </Leg>
              <Point
                time={minutesToClockString(times[i].end)}
                label={seg.to === 'DESTINATION' ? destinationName : seg.to}
                spoken={sentence(done && 'Done', `${isLast ? 'Arrive at' : 'Reach'} ${seg.to === 'DESTINATION' ? destinationName : seg.to} at ${minutesToClockString(times[i].end)}`)}
                above={walkRail}
                below={railInto(next)}
                colour={boardingColour(next)}
                flag={isLast}
              />
            </View>
          )
        }

        const colour = colourOf(seg)
        const name = routeLabel(routeLookup[seg.mode]) || seg.mode
        const stops: any[] = seg.stops ?? []
        const stopCount = Math.max(0, stops.length - 1)
        const walksOver = seg.transfer && !seg.transfer.sameStop
        const wait = times[i].wait
        //during the ride only what is still ahead is worth hearing
        const stillAhead = stops.slice(current ? Math.max(1, subProgress) : 1, -1).map((stop) => stop.name)

        return (
          <View key={i} style={done && styles.done}>
            {/* changing between two stops gets its own stretch of line and its own point: it is
                the one part of a trip the rider can get wrong on their own */}
            {walksOver && (
              <>
                <Leg rail={walkRail} spoken={sentence(done && 'Done', `Walk ${minutesSaid(seg.transfer.minutes)} to change buses`)}>
                  <WalkTitle minutes={seg.transfer.minutes} />
                </Leg>
                <Point
                  time={minutesToClockString(times[i].start - wait)}
                  label={seg.boardStop}
                  spoken={sentence(done && 'Done', `Reach ${seg.boardStop} at ${minutesToClockString(times[i].start - wait)}`)}
                  above={walkRail}
                  below={{ colour }}
                  colour={colour}
                />
              </>
            )}

            <Leg
              rail={{ colour }}
              current={current}
              expanded={expanded}
              onPress={stopCount > 1 ? toggle : undefined}
              hint="Shows or hides the stops on this ride"
              spoken={sentence(
                status,
                seg.transfer?.sameStop && `Change to the ${name} here`,
                name,
                !current && wait > 0 && `Wait ${minutesSaid(wait)}`,
                `Leaves at ${minutesToClockString(seg.departsAtMin)}`,
                `${stopCount} ${stopCount === 1 ? 'stop' : 'stops'}, ${minutesSaid(seg.minutes)}`,
                expanded && stillAhead.length > 0 && `${current ? 'Stops still to come' : 'Stops on the way'}: ${stillAhead.join(', ')}`,
              )}
            >
              {seg.transfer?.sameStop && (
                <Text style={[styles.change, { color: theme.text }]}>Change to the {name} here</Text>
              )}
              <View style={styles.legHead}>
                <View style={[styles.routeMark, { backgroundColor: colour }]} />
                <Text style={[styles.legTitle, { color: theme.text }]} numberOfLines={1}>{name}</Text>
              </View>
              <Text style={[styles.legSub, { color: theme.textSecondary }]}>
                {wait > 0 ? `Wait ${wait} min · ` : ''}Leaves {minutesToClockString(seg.departsAtMin)}
              </Text>
              <Text style={[styles.legSub, { color: theme.textMuted }]}>
                {stopCount} {stopCount === 1 ? 'stop' : 'stops'} · {seg.minutes} min
              </Text>
              {expanded && (
                <View style={styles.detail}>
                  {/* the two ends are already on the line as points of their own */}
                  {stops.slice(1, -1).map((s, j) => {
                    const isNext = current && j + 1 === subProgress
                    return (
                      <Text
                        key={j}
                        style={[
                          styles.detailText,
                          { color: isNext ? theme.text : theme.textSecondary },
                          isNext && styles.nextStop,
                          current && j + 1 < subProgress && styles.passed,
                        ]}
                      >
                        {s.name}{isNext ? ' · next' : ''}
                      </Text>
                    )
                  })}
                </View>
              )}
            </Leg>

            <Point
              time={minutesToClockString(times[i].end)}
              label={seg.alightStop}
              sub="Get off here"
              spoken={sentence(done && 'Done', `Get off at ${seg.alightStop} at ${minutesToClockString(times[i].end)}`)}
              above={{ colour }}
              below={railInto(next)}
              colour={colour}
              flag={isLast}
            />
          </View>
        )
      })}
    </View>
  )
}

function WalkTitle({ minutes }: { minutes: number }) {
  const theme = useTheme()
  return (
    <View style={styles.legHead}>
      <SymbolView name={{ ios: 'figure.walk', android: 'directions_walk' }} tintColor={theme.textSecondary} size={16} />
      {/* never "Walk 0 min": the walk is short, but the rider still has to do it */}
      <Text style={[styles.legTitle, { color: theme.text }]}>Walk {Math.max(1, Math.round(minutes))} min</Text>
    </View>
  )
}

//a place on the line and the time the rider is there. the rail is drawn through the point so
//the line stays unbroken however many lines the stop's name wraps onto
function Point({ time, label, spoken, sub, above, below, colour, hollow, flag, dim }: {
  time: string
  spoken: string
  label: string
  sub?: string
  above?: Rail
  below?: Rail
  colour?: string
  hollow?: boolean
  flag?: boolean
  dim?: boolean
}) {
  const theme = useTheme()
  const fill = colour ?? theme.text
  return (
    <View accessible accessibilityLabel={spoken} style={[styles.row, dim && styles.done]}>
      <Text style={[styles.time, { color: theme.text }]}>{time}</Text>
      <View style={styles.railCol}>
        <View style={flag ? styles.stubFlag : styles.stub}>{above && <RailLine rail={above} />}</View>
        {flag ? (
          <View style={[styles.flag, { backgroundColor: theme.text }]}>
            <SymbolView name={{ ios: 'flag.fill', android: 'flag' }} tintColor={theme.background} size={10} />
          </View>
        ) : (
          <View style={[styles.dot, { borderColor: fill, backgroundColor: hollow ? theme.background : fill }]} />
        )}
        <View style={styles.railGrow}>{below && <RailLine rail={below} />}</View>
      </View>
      <View style={styles.pointBody}>
        <Text style={[styles.pointLabel, { color: theme.text }]} numberOfLines={2}>{label}</Text>
        {!!sub && <Text style={[styles.pointSub, { color: theme.textMuted }]}>{sub}</Text>}
      </View>
    </View>
  )
}

//the stretch between two points: the rail on the left, what happens on it on the right
function Leg({ rail, children, spoken, hint, onPress, expanded, current }: {
  rail: Rail
  spoken: string
  hint?: string
  children: React.ReactNode
  onPress?: () => void
  expanded?: boolean
  current?: boolean
}) {
  const theme = useTheme()
  const body = (
    <View style={styles.row}>
      <View style={styles.timeSpacer}>
        {current && <Text style={[styles.now, { color: theme.text }]}>NOW</Text>}
      </View>
      <View style={styles.railCol}>
        <View style={styles.railGrow}>{rail && <RailLine rail={rail} />}</View>
      </View>
      <View style={styles.legBody}>
        <View style={styles.legContent}>{children}</View>
        {onPress && (
          <SymbolView
            name={expanded ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
            tintColor={theme.textMuted}
            size={16}
          />
        )}
      </View>
    </View>
  )
  if (!onPress) return <View accessible accessibilityLabel={spoken}>{body}</View>
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} accessibilityState={{ expanded: !!expanded }}>
      {body}
    </Pressable>
  )
}

//react native cannot draw a dotted border down one side of a view, so the dotted rail is a column
//of real dots. it is positioned absolutely so its length never makes the row taller, the row
//sets the height and the overflow is clipped
const RAIL_DOTS = Array.from({ length: 90 }, (_, i) => i)

function RailLine({ rail }: { rail: NonNullable<Rail> }) {
  if (!rail.dotted) return <View style={[StyleSheet.absoluteFill, styles.solid, { backgroundColor: rail.colour }]} />
  return (
    <View style={[StyleSheet.absoluteFill, styles.dotted]}>
      {RAIL_DOTS.map(i => <View key={i} style={[styles.railDot, { backgroundColor: rail.colour }]} />)}
    </View>
  )
}

const TIME_WIDTH = 70
const RAIL_WIDTH = 20
const DOT_SIZE = 12
const FLAG_SIZE = 20
//the first line of a stop's name is this tall, and the marker sits level with its middle
const LABEL_LINE = 20

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  done: { opacity: 0.4 },

  time: { width: TIME_WIDTH, fontSize: 13, lineHeight: LABEL_LINE, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timeSpacer: { width: TIME_WIDTH, justifyContent: 'center' },
  now: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },

  railCol: { width: RAIL_WIDTH, alignItems: 'center' },
  stub: { width: 5, height: (LABEL_LINE - DOT_SIZE) / 2 },
  stubFlag: { width: 5, height: (LABEL_LINE - FLAG_SIZE) / 2 },
  railGrow: { flex: 1, width: 5, minHeight: 4 },
  solid: { borderRadius: 0 },
  dotted: { alignItems: 'center', gap: 4, paddingTop: 3, overflow: 'hidden' },
  railDot: { width: 3, height: 3, borderRadius: 1.5 },
  dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2, borderWidth: 3 },
  flag: { width: FLAG_SIZE, height: FLAG_SIZE, borderRadius: FLAG_SIZE / 2, alignItems: 'center', justifyContent: 'center' },

  pointBody: { flex: 1, paddingLeft: 12 },
  pointLabel: { fontSize: 16, lineHeight: LABEL_LINE, fontWeight: '700' },
  pointSub: { fontSize: 13, fontWeight: '500', marginTop: 1 },

  legBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingVertical: 14 },
  legContent: { flex: 1 },
  legHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  routeMark: { width: 12, height: 12, borderRadius: 2 },
  legTitle: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  legSub: { fontSize: 13, marginTop: 3 },
  change: { fontSize: 13, fontWeight: '700', marginBottom: 6 },

  detail: { marginTop: 10, gap: 6 },
  detailText: { fontSize: 13, lineHeight: 18 },
  passed: { opacity: 0.45, textDecorationLine: 'line-through' },
  nextStop: { fontWeight: '700' },
})
