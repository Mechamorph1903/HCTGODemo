//the buses that run a route, each as { start, end } in minutes after midnight, and `end` is
    //always when that bus is DOCKED: a pass at a stop after it does not exist. this is the one place
    //that decides who is on the road and when - the route page's stop times, the timetable the trip
    //planner searches and scheduleAlignment all read it, so they cannot disagree
    //
    //runtime.start / runtime.end belong to the one bus every route has. with only that bus running
    //(isDualBus false) that is the whole route - blue ends at 6:00 on its own, since an hourly bus
    //that starts at 6:00 cannot be anywhere at 6:30
    //
    //when the second bus is deployed (isDualBus true) it is its own bus, half a headway behind the
    //first, with its own window: runtime.secondStart is the minute it first passes the first stop
    //(630 for 10:30 AM) and runtime.secondEnd is when it is docked (1110 for 6:30 PM). left out, the
    //second bus runs the same hours as the first, which is how a dual route behaved before these existed
    export const busesOf = (route) => {
        const { start, end, secondStart, secondEnd } = route.runtime
        if (!route.isDualBus) return [{ start, end }]

        const gap = route.frequency[1] || route.frequency[0] / 2
        return [
            { start, end },
            { start: secondStart ?? start + gap, end: secondEnd ?? end },
        ]
    }

    //days are numbered the way Date.getDay() numbers them: 0 is Sunday, 6 is Saturday
    export const todayIndex = () => new Date().getDay()

    //RUNS. a run is one trip around the loop: which bus, and the minute it leaves the first stop.
    //a stop is reached on that run at start + the stop's minuteOffset, so the offsets still say how
    //far round the loop each stop is - the runs only say when each trip sets off
    //
    //a route with a runs list (made in the admin's Runs section) uses it. each run has the days it
    //runs on, so a saturday can differ from a weekday, and a run on bus 2 or later only counts while
    //the extra buses are out (isDualBus) - the same daily switch dispatch already flips
    //
    //end, when a run has one, is when that bus is docked: stops past it are not served on that run.
    //the last run of the day often stops short of the whole loop
    //
    //a route with no runs list yet gets its runs worked out from the old fields (busesOf) exactly as
    //before, so nothing changes for a route until it is switched over
    //
    //above all of it, the route's own days (route.days, ticked in the admin's Details): a route
    //does not run on a day it is not set to, whatever its runs say. with no days set, a route with
    //runs leaves it to them, and one without runs monday to friday - what every screen assumed
    //before days could be set
    export const WEEKDAYS = [1, 2, 3, 4, 5]
    const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
    export const routeDays = (route) => {
        if (Array.isArray(route.days)) return route.days
        return Array.isArray(route.runs) && route.runs.length ? EVERY_DAY : WEEKDAYS
    }

    //a run that is docked the minute it leaves is not a trip at all: it is the bus arriving back at
    //the first stop to be parked. the old rule made one at the end of every bus's day (blue's 6:00 pm
    //at its first stop), which riders read as a bus they could still catch - and, once the last time
    //was marked, as the last bus. so it is never counted, from the runs list or the old fields
    const isTrip = (run) => run.end == null || run.end > run.start

    export const runsOf = (route, day = todayIndex()) => {
        if (!routeDays(route).includes(day)) return []
        if (Array.isArray(route.runs) && route.runs.length) {
            return route.runs
                .filter(run => !Array.isArray(run.days) || run.days.includes(day))
                .filter(run => (run.bus ?? 1) === 1 || route.isDualBus)
                .map(run => ({ id: run.id, bus: run.bus ?? 1, start: run.start, end: run.end ?? null }))
                .filter(isTrip)
                .sort((a, b) => a.start - b.start)
        }
        return busesOf(route).flatMap((bus, index) => {
            const runs = []
            //the same steps passTimesOf takes, one loop time apart, each docked at the bus's end. one
            //leaving at the end time itself would be docked as it left, so the steps stop short of it
            for (let start = bus.start; start < bus.end; start += route.frequency[0]) {
                runs.push({ id: `b${index + 1}-${start}`, bus: index + 1, start, end: bus.end })
            }
            return runs
        }).sort((a, b) => a.start - b.start)
    }

    //the minute a run reaches a stop, or null when that bus is docked before it gets there
    export const runTimeAt = (run, minuteOffset) => {
        const time = run.start + minuteOffset
        return run.end != null && time > run.end ? null : time
    }

    //every minute any bus passes a stop on one day, in order
    export const stopPassTimes = (route, minuteOffset, day = todayIndex()) =>
        runsOf(route, day)
            .map(run => runTimeAt(run, minuteOffset))
            .filter(time => time != null)
            .sort((a, b) => a - b)

    //how a route is running today as far as riders are concerned: the delay dispatch has set, if any
    const activeDelay = (route) => {
        const status = route.routeStatus
        return status?.status === "Active" && status?.type === "Delay" ? (Number(status.time) || 0) : 0
    }

    //a stop's whole day as clock strings, delay included - the timetable on the route page
    export const stopScheduleOn = (route, minuteOffset, day = todayIndex()) =>
        stopPassTimes(route, minuteOffset + activeDelay(route), day).map(minutesToClockString)

    //the next few times a bus is at this stop today, as minutes after midnight, at or after nowMin.
    //an active delay shifts them exactly as stopScheduleOn does, so a card and the full schedule
    //never show different times for the same bus. empty once today's last bus has gone
    export const upcomingPasses = (route, stop, nowMin, count = 2) =>
        stopPassTimes(route, stop.minuteOffset + activeDelay(route))
            .filter(t => t >= nowMin)
            .slice(0, count)

    //the last minute any bus on the route is out on a day, for "ended for the day" and the run time
    //shown. a run with no end of its own finishes a whole loop after it leaves. 0 when nothing runs
    export const routeDayEnd = (route, day = todayIndex()) =>
        runsOf(route, day).reduce((latest, run) => Math.max(latest, run.end ?? run.start + route.frequency[0]), 0)

    //whether a route runs at all on a day - a route with weekday runs only has none on a sunday
    export const runsOnDay = (route, day = todayIndex()) => runsOf(route, day).length > 0

    //a route riders can catch at all: switched on and not pulled from service
    const inService = (route) => route.isActive !== false && !route.outOfService

    //whether any bus runs anywhere on a day. what "no service today" means now that days come from
    //each route's runs rather than being every weekday
    export const servesDay = (routes, day = todayIndex()) => routes.some(route => inService(route) && runsOnDay(route, day))

    //the first day from `day` on (today included) that a route runs, for showing a timetable on a
    //day it does not. null when it never runs
    export const nextRunDay = (route, day = todayIndex()) => {
        for (let ahead = 0; ahead < 7; ahead++) {
            if (runsOnDay(route, (day + ahead) % 7)) return (day + ahead) % 7
        }
        return null
    }

    //the first bus of a day across every route in service, in minutes after midnight. null when
    //nothing runs that day
    export const firstBusOn = (routes, day = todayIndex()) => {
        const starts = routes.filter(inService).flatMap(route => runsOf(route, day).map(run => run.start))
        return starts.length ? Math.min(...starts) : null
    }

    export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

    //a route's days in words: "Every day", "Monday to Friday", or "Monday, Wednesday and Friday".
    //a run of three or more days in a row reads as a range
    export const daysInWords = (days) => {
        const sorted = [...new Set(days)].sort((a, b) => a - b)
        if (sorted.length === 7) return 'Every day'
        if (!sorted.length) return 'No days'
        const consecutive = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1)
        if (consecutive && sorted.length >= 3) return `${DAY_NAMES[sorted[0]]} to ${DAY_NAMES[sorted[sorted.length - 1]]}`
        const names = sorted.map(d => DAY_NAMES[d])
        return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    }

    //every minute one bus passes a stop on a single day, in order. one bus is always a full
    //frequency[0] apart - the closer spacing of a dual route comes from the two buses, not from
    //either of them running faster
    export const passTimesOf = (route, minuteOffset, bus) => {
        const times = []
        for (let departure = bus.start; departure + minuteOffset <= bus.end; departure += route.frequency[0]) {
            times.push(departure + minuteOffset)
        }
        return times
    }

    //This function is what will be used to generate the stop times for stops in a route
    //It takes the minute offset of a stop and calculates every arrival time of that stop while the
    //route's buses are running (see busesOf), as clock strings in order
    export default function scheduleGenerator(minuteOffset, startTime, endTime, frequency, isDualBus, routeStatus, secondStart, secondEnd){
        let adjustedOffset = minuteOffset

        if (routeStatus?.status === "Active" && routeStatus?.type === "Delay"){
            adjustedOffset = minuteOffset + (Number(routeStatus.time) || 0)
        }

        const route = { frequency, isDualBus, runtime: { start: startTime, end: endTime, secondStart, secondEnd } }

        return busesOf(route)
            .flatMap(bus => passTimesOf(route, adjustedOffset, bus))
            .sort((a, b) => a - b)
            .map(minutesToClockString)
    }

    //turns a raw minute count (past midnight) into a "H:MM AM/PM" display string
    export function minutesToClockString(totalMinutes){
        totalMinutes = Math.round(((totalMinutes % 1440) + 1440) % 1440) //prevents times going past 12:59 and handle the next-day rollover.
        let hour = Math.floor(totalMinutes/60)
        let minute = totalMinutes % 60
        let ampm = hour >= 12 ? "PM": "AM"

        if (hour > 12){
            hour -=12
        }

        if (hour === 0){
            hour = 12
        }

        if (minute < 10){
            minute = "0" + minute
        }

        return `${hour}:${minute} ${ampm}`
    }

    //same idea but formatted as "HH:MM" for an <input type="time">
    export const minutesToTimeInput = (min) => {
        const h = Math.floor(min / 60) % 24
        const m = Math.round(min % 60)
        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
    }

    //scans a stop's precomputed arrival times and returns the next one after right now, or "Ended for the day" if there isn't one
    export function getNextArrivalStatus(stopTimesArray, endTime) {
    // 1. Get the current time in minutes past midnight
    const now = new Date();
    const currentMinutes = (now.getHours() * 60) + now.getMinutes();

    // 2. Safety Gate: If current time is strictly past the route's closing time
    if (currentMinutes > endTime || stopTimesArray.length === 0) {
        return "Ended for the day";
    }

    // Helper to turn a clock string like "6:42 AM" or "1:15 PM" back into minutes past midnight
    const clockStringToMinutes = (timeStr) => {
        const [time, ampm] = timeStr.split(" ");
        let [hours, minutes] = time.split(":").map(Number);
        
        if (ampm === "PM" && hours !== 12) hours += 12;
        if (ampm === "AM" && hours === 12) hours = 0;
        
        return (hours * 60) + minutes;
    };

    // 3. Find the first scheduled time that happens *after* or *at* right now
    for (let timeString of stopTimesArray) {
        const scheduledMinutes = clockStringToMinutes(timeString);
        if (scheduledMinutes >= currentMinutes) {
            return timeString; // Found it! Return the pretty string like "2:15 PM"
        }
    }

    // 4. Fallback if the loop finishes but somehow missed a window right at the boundary
    return "Ended for the day";
    } //made by Gemini was too tired from today's work and I needed to get ready for ms. sarah presentation