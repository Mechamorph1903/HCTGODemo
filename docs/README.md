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
| [Following a trip](following-a-trip.md) | After Start Trip: changing legs, crossing off stops, "Get off here", alerts |
| [Live buses](live-buses.md) | From tracker to map: the feeds, the poller, matching a bus to its route, and what happens when buses are missing |
| [How data reaches the app](data.md) | The saved copy, how dashboard changes arrive within seconds, offline, and service halts |

Those pages are shared with the mobile app and speak of "the phone"; in the browser the saved copy
lives in the browser's local storage instead, and there is no background location.

## What is different on the web

- `src/App.tsx` stands in for the phone's `app/_layout.tsx` and `app/(tabs)/_layout.tsx`: the
  providers, the five tabs and the tab bar. The Trip tab turning red during a trip is done here as
  well as in the phone's tab layout.
- Phone-only modules are pointed at stand-ins in `src/web` by `vite.config.js`. The README's
  "How the web build works" table lists them.
- A few files are web versions and are never copied over from mobile: `tasks/liveLocationTask.ts`,
  `utils/tripAlerts.ts`, `hooks/usePushToken.ts` and `data/firebase.js`.

## Building and hosting

`npm run build` makes a static site in `dist/`, which can be hosted anywhere that serves files. Every
address should serve `index.html`, since the app handles its own addresses (`/trip`, `/routes` and so
on). The `VITE_` variables in `.env` are built into the site, so the Mapbox token should be
restricted to the site's address in the Mapbox dashboard.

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
