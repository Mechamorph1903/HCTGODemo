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

    //the next few times a bus is at this stop today, as minutes after midnight, at or after nowMin.
    //an active delay shifts them exactly as scheduleGenerator does, so a card and the full schedule
    //never show different times for the same bus. empty once today's last bus has gone
    export const upcomingPasses = (route, stop, nowMin, count = 2) => {
        const status = route.routeStatus
        const delay = status?.status === "Active" && status?.type === "Delay" ? (Number(status.time) || 0) : 0
        return busesOf(route)
            .flatMap(bus => passTimesOf(route, stop.minuteOffset + delay, bus))
            .sort((a, b) => a - b)
            .filter(t => t >= nowMin)
            .slice(0, count)
    }

    //the last minute any bus on the route is out, for "ended for the day" and the run time shown
    export const routeDayEnd = (route) =>
        busesOf(route).reduce((latest, bus) => Math.max(latest, bus.end), 0)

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