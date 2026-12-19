# Bus times

Every time a rider sees, on a route page, a favourite stop, the map or a trip plan, comes from
`src/utils/schedule.js`. Nothing is stored as a timetable: times are worked out from a few fields
on each route and stop, so changing one field on the dashboard changes every time that depends on it.

## The pieces

**A run** is one trip of one bus around the route, from the first stop. Each route keeps a list of
them in `route.runs`, set on the admin route page under Runs:

```
{ id: "b1-0600", bus: 1, start: 360, end: 420, days: [1, 2, 3, 4, 5] }
```

- `start` is when the bus leaves the first stop, in minutes after midnight (360 is 6:00 AM).
- `end`, if set, is when the bus stops for the day partway round (for a break or the end of
  service). Stops it would reach after that get no time from this run.
- `days` are the days this run happens, 0 for Sunday to 6 for Saturday.
- `bus` is 1 or 2. Bus 2's runs only count while the route's "two buses" setting (`isDualBus`) is on.

**A stop's offset** (`stop.minuteOffset`) is how many minutes after leaving the first stop a bus
reaches it. A bus on the 6:00 run is at a stop with offset 12 at 6:12.

**The route's days** (`route.days`) are the days the route runs at all, ticked in the route's
Details. They come before the runs: a run ticked for Saturday does not happen if the route is off on
Saturdays. A route with no days set leaves it to its runs, or runs Monday to Friday if it has no runs
list either.

## How a day's times are worked out

`runsOf(route, day)` lists the runs on a day:

1. Nothing, if the route is not set to run that day.
2. Otherwise the runs ticked for that day, leaving out Bus 2 if the route is down to one bus.
3. A run that ends the moment it leaves is dropped. That is the bus arriving back at the first stop
   to park, not a trip anyone can catch.

Then for a stop, each run gives one time, `start + minuteOffset`, unless that is past the run's `end`
(`runTimeAt`). `stopPassTimes` collects them in order.

### Routes without a runs list

A route that has never had its runs set up still uses its older fields: `runtime.start`/`end`,
`runtime.secondStart`/`secondEnd` for the second bus, and `frequency[0]`, the length of one loop.
`runsOf` turns these into runs on the fly, one every loop from the start time, and the results are
identical to what the app showed before runs existed. Pressing **Set up runs** on the dashboard
writes that same list out, so switching a route over changes no times.

## Delays

A delay set on the dashboard (`route.routeStatus` with type Delay) pushes every upcoming time on that
route later by its minutes. `activeDelay` reads it, and `stopScheduleOn` and `upcomingPasses` add
it, so the route page, favourite stops and the full schedule always agree. The trip planner builds
today's timetable with the delay included too.

## What riders see

| Where | What it uses |
| --- | --- |
| Route page, "Next Scheduled" | The next time at that stop today, from `stopScheduleOn` |
| Route page, a stop's full schedule | Every time at that stop on the day shown |
| Route page, "Runs: Monday to Friday" | The days the route has any runs, in words (`daysInWords`) |
| Route page on a day off | "This route does not run on Saturdays", with the next day it runs shown instead |
| Favourite stops | The live bus estimate if a bus is tracked, otherwise the next scheduled time |
| "Done for the day" | No more times at that stop today |

**Last bus.** When a stop's next time is its last of the day, the route page says "Last bus" instead
of "Next Scheduled", the last time in the full schedule is marked "Last", and a favourite stop shows
"Last bus today" when only one more bus is coming. After that bus there is no other way to catch the
route there that day.

## Checking it

The tests for this file live in the mobile project (`Mobile/HCTGoLive`, `src/utils/runs.test.js`),
since `schedule.js` is the same file in both. They cover old routes keeping their exact times, days
and two-bus routes, runs that end early, and the parked-bus run never being counted.
