//the clock times a planned trip never carried. a bus leg knows when it leaves, but a walk only
//knows how long it takes, so walks are hung off the buses around them: the walk to the first
//stop is timed back from that bus, and anything after a bus starts when the rider steps off

export type LegTimes = { start: number, end: number, wait: number }

const isRide = (seg: any) => Number.isFinite(seg?.departsAtMin)

//leaveAtMin is when the rider sets off, for the cases where that is not what the plan assumed:
//"leave now" keeps moving after the plan was made, and arrive by leaves as late as it can
export const legTimes = (option: any, leaveAtMin?: number): LegTimes[] => {
  const segments: any[] = option?.segments ?? []
  const times: LegTimes[] = segments.map(() => ({ start: NaN, end: NaN, wait: 0 }))

  //rides first, they are the fixed points everything else is measured from
  segments.forEach((seg, i) => {
    if (isRide(seg)) times[i] = { start: seg.departsAtMin, end: seg.departsAtMin + seg.minutes, wait: 0 }
  })

  segments.forEach((seg, i) => {
    if (isRide(seg)) return
    const next = segments[i + 1]
    let start: number
    if (i > 0) {
      start = times[i - 1].end
    } else if (isRide(next)) {
      //capped at the last moment that still makes the bus. a rider running late should see the
      //time they have to leave by, not a timeline that reaches the stop after the bus has gone
      const latest = next.departsAtMin - seg.minutes
      start = Math.min(leaveAtMin ?? latest - (next.waitMin || 0), latest)
    } else {
      start = leaveAtMin ?? option.leaveByMin
    }
    times[i] = { start, end: start + seg.minutes, wait: 0 }
  })

  //the wait is measured from reaching this bus's pole, never from now. a second bus can leave
  //an hour from now and still be only a three minute wait for someone stepping off the first
  segments.forEach((seg, i) => {
    if (!isRide(seg) || i === 0) return
    const walkOver = seg.transfer && !seg.transfer.sameStop ? seg.transfer.minutes : 0
    times[i].wait = Math.max(0, Math.round(seg.departsAtMin - (times[i - 1].end + walkOver)))
  })

  return times
}
