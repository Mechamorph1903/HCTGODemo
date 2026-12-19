# Trip planner

The Trip screen plans on the phone itself, with no server involved: it builds a timetable from the
route data, finds the stops a rider could walk to, and searches for the earliest way to get there.
The search is RAPTOR, the method most transit apps use. The code is split between
`src/utils/navigation.js` (timetable, transfers, search) and `src/app/(tabs)/trip.tsx` (the screen).

## 1. The timetable

`timetableBuilder(routes, allStops, { day })` turns every route into a list of trips, one per run
(see [Bus times](schedule.md)), each with a time at every stop.

- **Routes left out:** switched off (`isActive: false`) or pulled from service (`outOfService`).
  Stops the dashboard marks as skipped are left out of their route.
- **Two days at once:** the plan's day and the day after (times past midnight count on past 1440),
  so a plan made in the evening can carry on into the next morning's buses.
- **Riding through the end of the loop:** each trip lists the route's stops twice. The second time
  round is the same bus on its next run that day, so a rider can stay on past the first stop instead
  of being told to get off and wait. After a bus's last run there is no second time round, except
  that it still gets back to the first stop before it parks, so a rider can get off there.
- **Delays:** today's timetable includes any active delay. A plan for another day uses the plain
  schedule, since a delay today says nothing about tomorrow.
- **Times past a run's end** are left blank (`Infinity` in the code), so the search never boards or
  arrives by a bus that has stopped for the day.

## 2. Transfers

`buildTransfers` reads each stop's `transfer.stopIds`, the stops a rider can walk to and change buses,
set by hand on the dashboard. Each transfer takes at least 2 minutes (`MIN_TRANSFER_MINUTES`), so a bus
arriving at 7:10 does not "connect" to one leaving at 7:10. Two routes sharing a pole is not enough on
its own to make a transfer: the dashboard never creates one automatically.

## 3. Walking

- The planner looks for stops within about 800 m of the start (`MAX_WALK_METERS`), and a little
  further at the destination end.
- Walking minutes for the closest candidates come from Mapbox walking directions, so a stop across a
  river or a highway is not treated as close. Results are cached on the phone. Anything not looked
  up is estimated at 83 m a minute, with 30% added for streets not being straight lines.
- A walk-only option appears when walking beats the bus, or when the whole walk is 6 minutes or less
  (`MAX_DIRECT_WALK_MINUTES`).

## 4. The search

`runRaptor` works in rounds: round 1 finds everywhere reachable on one bus, round 2 with one change,
round 3 with two. It keeps the earliest arrival at every stop for each number of buses, and
`reconstructJourney` walks back from the destination to rebuild the legs.

The options shown:

| Option | What it is |
| --- | --- |
| Best route | The earliest arrival |
| Least walking | The trip with the least walking, if that is a different trip |
| No road crossing | A trip that does not cross the route's road to reach a stop, when the best one does |
| Walk only | See walking, above |

Trips that ride the same buses between the same stops count as one, so the options are genuinely
different journeys rather than small variations of one.

## 5. Choosing a time

- **Leave now** plans from the current minute and keeps the plan moving with the clock.
- **Leave at** plans from the chosen time.
- **Arrive by** finds the latest time the rider can leave and still arrive in time.

If nothing runs on the chosen day, the screen says "No bus service" and suggests another day. Past
the day's last bus it says "No more buses today". The day comes from each route's days and runs, not
from a fixed weekday rule.

## 6. Starting a trip

**Start Trip** turns a plan into live navigation: the app follows the rider's position, crosses off
stops, and alerts them before their stop. It is only offered while buses are running: from 30
minutes before the day's first bus (`START_BEFORE_FIRST_BUS_MIN` in `trip.tsx`, so a rider can walk
out to catch it) until the last bus on any route is done. Inside those hours everything works as
normal, however long the trip. Outside them, or while service is halted from the dashboard, the plan
is shown with "Your first bus leaves Mon 6:11 AM" and a note that it is a plan only, and there is no
Start Trip button.

While a trip is running, the Trip tab shows red whenever another tab is open, so the rider always
knows a trip is going and where to get back to it.

## Changing the behaviour

| To change | Edit |
| --- | --- |
| How far riders are asked to walk to a stop | `MAX_WALK_METERS` in `navigation.js` |
| The shortest allowed transfer | `MIN_TRANSFER_MINUTES` in `navigation.js` |
| When a walk-only option is offered | `MAX_DIRECT_WALK_MINUTES` in `navigation.js` |
| How early before the first bus a trip can be started | `START_BEFORE_FIRST_BUS_MIN` in `trip.tsx` |
| Which stops connect | Not code: the stop's transfers on the dashboard |
