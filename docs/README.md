# HCTGo web build documentation

How the web build works, written for whoever looks after it next. The [README](../README.md) is the
overview; running it, the setup and the file layout are here.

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
| [How data reaches the app](data.md) | The saved copy, how dashboard changes arrive within about a minute, offline, and service halts |

Those pages are shared with the mobile app and speak of "the phone"; in the browser the saved copy
lives in the browser's local storage instead, and there is no background location.

## What is different on the web

- `src/App.tsx` stands in for the phone's `app/_layout.tsx` and `app/(tabs)/_layout.tsx`: the
  providers, the five tabs and the tab bar. The Trip tab turning red during a trip is done here as
  well as in the phone's tab layout.
- Phone-only modules are pointed at stand-ins in `src/web` by `vite.config.js`. The table under
  [How the web build works](#how-the-web-build-works) lists them.
- A few files are web versions and are never copied over from mobile: `tasks/liveLocationTask.ts`,
  `utils/tripAlerts.ts`, `hooks/usePushToken.ts` and `data/firebase.js`.

## Running it locally

### Prerequisites

- Node.js 20 or newer
- A Firebase project with Firestore enabled
- A Mapbox access token

### Installation

```bash
npm install
```

### Running

```bash
npm run dev
```

### Building

```bash
npm run build
npm run preview
```

The build is a static site in `dist/`, so it can be hosted anywhere that serves files.

### Environment variables

Create a `.env` file in the project root.

```
VITE_API_KEY=
VITE_AUTH_DOMAIN=
VITE_DATABASE_URL=
VITE_PROJECT_ID=
VITE_STORAGE_BUCKET=
VITE_MESSAGING_SENDER_ID=
VITE_APP_ID=
VITE_MAPBOX_TOKEN=
```

These are the same values as the mobile app's `EXPO_PUBLIC_` variables under Vite's prefix. They are
embedded in the built site and readable by anyone who opens it, so treat them as public identifiers
rather than secrets: access is enforced by Firestore security rules, and the Mapbox token should be
restricted to the site's address in the Mapbox dashboard.

## Project structure

```
src/
  app/              The mobile app's screens, unchanged
    (tabs)/         Home, Routes, Trip, Explore, Settings
    route/          Per-route detail page
    alerts.tsx      Alerts inbox
    info.tsx        Fares and service information
    tutorial.tsx    First-run tutorial
    attributions.tsx  Data sources and licences
  components/       Shared components, from the mobile app
  constants/        Theme palette and fonts, from the mobile app
  context/          Providers for transit data, bus positions, auth, theme, service status
  hooks/            Auth, theme, Explore data, place search
  utils/            Journey planning, schedule generation, trip tracking
  tasks/            Web version of the trip location task
  web/              Stand-ins for phone-only modules (maps, router, icons, location, fonts)
  lib/              localStorage in place of AsyncStorage
  App.tsx           Providers, tabs and screens; the web version of the mobile app's layouts
```

## How the web build works

The screens are React Native code. React Native Web draws `View`, `Text`, `Pressable` and
`ScrollView` as HTML, and `vite.config.js` points every phone-only module the screens import at a
stand-in in `src/web` with the same interface:

| Mobile module | Web stand-in |
| --- | --- |
| `@rnmapbox/maps` | `web/rnmapbox.tsx`, the map view, camera, sources, layers and markers the screens use, on Mapbox GL JS |
| `expo-router` | `web/expo-router.tsx`, on React Router. Tabs stay mounted while hidden, as on the phone, so a trip in progress survives switching tabs |
| `expo-symbols` | `web/expo-symbols.tsx`, drawing the Material Symbol the app already names for Android |
| `expo-location` | `web/expo-location.ts`, on the Geolocation API |
| `@react-native-async-storage/async-storage` | `lib/asyncStorage.js`, on localStorage |
| `@react-native-community/datetimepicker` | `web/datetimepicker.tsx`, the browser's date and time field |
| `Alert` | `web/alert.tsx`, a small dialog (React Native Web's own does nothing) |

Because the screens are untouched, bringing a mobile change across is a copy of the changed files.
Only `tasks/liveLocationTask.ts`, `utils/tripAlerts.ts`, `hooks/usePushToken.ts` and
`data/firebase.js` are web versions and are not copied over.

## Known limitations

- A browser cannot follow a trip with the screen off or the tab in the background, so trip progress
  pauses until the page is in front again. The mobile app keeps tracking in the background.
- No push notifications for dispatch alerts; they show in the app's alerts list. Trip alerts use
  browser notifications if the rider allows them.
- Tutorial clips need the Storage bucket to allow requests from the site's address (CORS). Until
  then the tutorial shows text only.
- Choosing a point on the map for home or work saves it without a street address, since the browser
  has no reverse geocoder.
- Arrival detection thresholds in `src/app/(tabs)/trip.tsx` were set from reasoning about GPS
  accuracy rather than field measurement, and warrant tuning on a real journey.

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
