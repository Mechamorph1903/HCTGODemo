# Following a trip

What happens after a rider presses **Start Trip**: how the app knows where they are, when it moves
them on to the next leg, and when it tells them to get off. Starting a trip is covered in the
[trip planner](trip-planner.md) guide.

The plan is frozen at the moment the trip starts, so the planner replanning in the background never
changes a trip someone is on.

## The rider's position

Progress comes from the rider's own GPS, not from bus positions, which arrive less often.

- **In the background.** `src/tasks/liveLocationTask.ts` keeps location coming with the phone locked
  in a pocket. On Android it runs as a foreground service, which is also what puts the ongoing
  navigation notification in the shade; on iOS it shows the blue location pill. Without it, progress
  would stall the moment the phone is put away and then lurch when it comes back out.
- **The web build** has no background location: progress pauses while the tab is hidden.

## Walking legs and changing legs

`src/utils/tripProgress.js` decides when one leg is done and the next begins. It is careful, because
skipping a leg from one bad GPS reading was the worst navigation bug the app had:

- The rider must be within 25 m of the leg's end (`ARRIVE_RADIUS_M`). The radius widens to whatever
  accuracy the phone reports, but never past 50 m (`ARRIVE_RADIUS_MAX_M`). It is generous because a
  walk ends where the directions line does, on the road rather than at the pole, and arriving a
  little early only switches the card to waiting for the bus.
- Two readings in a row must agree (`DWELL_SAMPLES`), since one stray reading is common. The phone
  only sends a new reading once the rider moves, so a rider standing still at the stop is counted
  again after 4 seconds (`DWELL_RECHECK_MS`) instead of waiting for a reading that never comes.
- The rider must have moved on from the last change of leg: 40 m
  (`MIN_TRAVEL_BETWEEN_ADVANCES_M`), or half the way to the next stop when that is nearer, so a
  transfer stop across the road still works. One reading can never finish two legs.

## On the bus

`src/utils/rideTracker.js` measures a bus ride as one number: metres travelled along the route's line
from the boarding stop. Asking "which stop am I nearest?" goes wrong halfway between stops, and on a
street the route drives twice it can pick the stop on the other pass.

- A stop is crossed off when the rider is level with it, give or take the length of a bus
  (`CROSS_MARGIN_M`, 12 m).
- **"Your stop is next"** comes once the stop before theirs is crossed.
- **"Get off here"** comes 45 m before the stop (`GET_OFF_M`), about when the bus starts pulling in.
- Readings vaguer than 65 m (`MAX_TRUSTED_ACCURACY_M`) move nothing. A reading can never move the
  rider further than a bus could really have driven since the last one, which stops a bad reading
  jumping to a later pass of the same street. More than 50 m off the line (`OFF_LINE_M`) means the
  rider is not on this bus, or the bus is on a detour.

**Boarding is worked out, not asked.** The app decides the rider is aboard from sustained vehicle
speed or from being carried past stops. The "I'm already on the bus" control corrects that guess
rather than being required, so a rider who presses nothing still sees the right thing.

**Getting off moves on by itself** once the rider is within 20 m of their stop along the line
(`ARRIVED_M`) for two readings, again re-counted after 4 seconds of standing still. Once "Get off
here" is showing, the boarding control turns into **I'm off the bus**, for a bus that stopped short
or a phone that went quiet; off the last bus it ends the trip.

## Alerts

`src/utils/tripAlerts.ts` sends "Your stop is next" and "Get off here" as a notification that buzzes
a phone in a pocket, and speaks them when a screen reader is on. Permission is asked when the rider
starts a trip, when the reason is obvious; saying no still leaves the trip working. The second alert
replaces the first rather than stacking up, and both are cleared once the rider is off the bus.

## The end of a trip

Arriving at the destination ends the trip after a short pause, cancelled if the rider moves back out
of range, so one jumpy reading cannot end a trip that is not over. **End Trip** ends it at any time.
While a trip runs, the Trip tab is red whenever another tab is open.

## Still to tune

These distances were set from reasoning about GPS accuracy, and have been tested with simulated GPS
but not yet on a real ride. If "Get off here" comes early or late on a real bus, `GET_OFF_M` is the
one to adjust. The checklist is in `REMINDERS.md`, section 4, in the project folder.
