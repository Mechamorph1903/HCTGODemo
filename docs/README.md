# HCTGo web build documentation

How the web build works, written for whoever looks after it next. The [README](../README.md) is the
overview and setup.

This build runs the rider app's own screens (`Mobile/HCTGoLive`) in the browser through React Native
Web. The screens, the schedule and the trip planner are the same files in both, so the guides below
apply to both builds.

## Guides

| Page | What it explains |
| --- | --- |
| [Bus times](schedule.md) | Where every time a rider sees comes from: a route's runs and days, stop offsets, delays, "Last bus" |
| [Trip planner](trip-planner.md) | How a trip is planned: the timetable, walking, transfers, the options offered, and when a trip can be started |

More pages are on the way: the web build's stand-ins for phone-only parts, keeping it in step with
the mobile app, and deploying it.

## What is different on the web

- `src/App.tsx` stands in for the phone's `app/_layout.tsx` and `app/(tabs)/_layout.tsx`: the
  providers, the five tabs and the tab bar. The Trip tab turning red during a trip is done here as
  well as in the phone's tab layout.
- Phone-only modules are pointed at stand-ins in `src/web` by `vite.config.js`. The README's
  "How the web build works" table lists them.
- A few files are web versions and are never copied over from mobile: `tasks/liveLocationTask.ts`,
  `utils/tripAlerts.ts`, `hooks/usePushToken.ts` and `data/firebase.js`.

## Keeping it in step with the mobile app

A change made on mobile comes across as a copy of the changed files, keeping each file's line
endings as they are in this repo. After copying, run `npx eslint .` and `npx vite build`.

## Where things are decided

| File | Decides |
| --- | --- |
| `src/utils/schedule.js` | Which buses run on a day, and when each one is at each stop |
| `src/utils/navigation.js` | The planner's timetable, transfers, walking limits and the RAPTOR search |
| `src/app/(tabs)/trip.tsx` | The Trip screen: planning, the options shown, starting and following a trip |
| `src/utils/rideTracker.js` | Where a rider is along a bus ride, and when "Get off here" appears |
