# HCTGo
The browser build of the Hub City Transit rider application. I used this to model what would be shown on the mobile app (built with Expo). Since React was close to React Native, it was easier for me to build with React and then convert to React Native.

My intention with this project was to provide a solution to Hattiesburg not having its transit information in an accessible location. Its content was hosted on a website, and I believed a mobile app was more in line with modern standards. I got this idea from my experience with Transit app in Maryland and Ventra app in Chicago. It became a passion project to at least try and emulate that for Hattiesburg, home to my alma mater, the University of Southern Mississippi.

N.B: I am done with this, but I ask Claude to carry the changes I make on the mobile app across here for continuity. Since December 2026 this build runs the mobile app's own screens in the browser through React Native Web, so the two stay in step.

|  |  |  |  |
|---|---|---|---|
| <img src="./src/assets/Screenshots/New/Home_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Routes_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Trip_3.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Explore_1.PNG" width="260"> |

---

## Contents

- [Overview](#overview)
- [Features](#features)
- [Screens](#screens)
- [Admin dashboard](#admin-dashboard)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [Architecture notes](#architecture-notes)
- [Known limitations](#known-limitations)
- [Related projects](#related-projects)

How the app works inside, for whoever maintains it: see [docs](docs/README.md).

---

## Overview

HCTGo answers three questions for a rider: where is my bus, how do I get where I am
going, and what does Hattiesburg have to offer.

Route, stop and vehicle data is held in Firebase and administered through a separate
dispatch dashboard. Live vehicle positions come from the transit authority's ArcGIS
feed. The application reads both and does its own journey planning in the browser.

This is the web build of the HCTGo mobile app. The screens in `src/app` are the mobile app's own,
copied across unchanged; the parts of the phone that a browser does not have (native maps, GPS in
the background, push notifications) are swapped for web stand-ins in `src/web`. See
[How the web build works](#how-the-web-build-works).

---

## Features

**Live network map.** Every active route drawn from its traced path, with stops and
real-time bus positions. Tapping a stop shows which routes serve it and where a rider
can transfer.

**Journey planning.** Enter an origin and destination and the app produces several
viable journeys, optimised for speed, for least walking, or for fewest transfers.
Planning accounts for scheduled departure times, so a journey leaving now and the same
journey leaving in an hour can differ.

**Turn-by-turn navigation.** Once a journey begins, the interface reduces to the
current leg. Walking legs show turn instructions; riding legs show the number of stops
remaining and warn before the alighting stop. Completed legs and completed steps are
dimmed as the rider progresses.

**Service alerts.** Delays, suspensions and notices published by dispatch appear in the
app and as push notifications, with an unread indicator on the home screen. A delayed
route says so on its page and in the routes list.

**Favourites, home and work.** Riders can star stops and routes for quick access and
prioritised alerts, and save a home and work address for one-tap trips. Home and work are
stored on the phone only and can be changed from the trip screen (press and hold) or in
Settings.

**Explore.** What's on in Hattiesburg this week, from the City and Downtown Hattiesburg
calendars, and a local directory of places by category. Each event and place can be turned
into a trip with one tap, and events show whether a bus stop is in walking distance.

**Fares and service information.** Current fares, who qualifies for reduced or free
fares, and service hours and holidays, all set by HCT from the dispatch dashboard.

**Tutorial and accessibility.** A short tutorial explains the map, routes and trip
planning. Controls are labelled for screen readers, the map has buttons for zoom and
location, and trip guidance can be followed without looking at the screen.

**Offline tolerance.** Routes, stops and fares are saved on the phone, so the app opens
and remains usable without a connection. A notice tells the rider how old the saved data
is, and an offline request never overwrites the saved copy with an empty answer.

---

## Screens

### Home and alerts

The live map with route filters, favourite stops with how far away the next bus is, and the alerts inbox.

|  |  |  |
|---|---|---|
| <img src="./src/assets/Screenshots/New/Home_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Home_2.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Alerts_1.PNG" width="260"> |

### Routes

Every line at a glance, then each route's map, description, transfers, a delay banner when
dispatch posts one, and each stop's full daily schedule.

|  |  |  |
|---|---|---|
| <img src="./src/assets/Screenshots/New/Routes_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Routes_2.PNG" width="260"> | <img src="./src/assets/Screenshots/New/RoutePage_1.PNG" width="260"> |
| <img src="./src/assets/Screenshots/New/RoutePage_2.PNG" width="260"> | <img src="./src/assets/Screenshots/New/RoutePage_3.PNG" width="260"> |  |

### Trip planning and navigation

Pick a destination, compare options, and follow the trip step by step.

|  |  |  |
|---|---|---|
| <img src="./src/assets/Screenshots/New/Trip_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Trip_2.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Trip_3.PNG" width="260"> |

### Explore

This week's events with their details, and the local directory filtered by category.

|  |  |  |  |
|---|---|---|---|
| <img src="./src/assets/Screenshots/New/Explore_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Explore_2.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Explore_3.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Explore_4.PNG" width="260"> |

### Information, settings and tutorial

|  |  |  |  |
|---|---|---|---|
| <img src="./src/assets/Screenshots/New/Information_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Settings_1.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Settings_2.PNG" width="260"> | <img src="./src/assets/Screenshots/New/Tutorial_1.PNG" width="260"> |

---

## Admin dashboard

The staff side of HCTGo, which I also built: a web dashboard where Hub City Transit staff run
everything the rider app shows. Its code is private, as it holds the transit system's controls, so
these screenshots stand in for it. It is React and Vite on the same Firebase project, with Mapbox
maps and Cloud Functions for the live bus feed and rider notifications.

What staff do there:

- **Watch the network.** Every route and stop on one map, with a control that halts all service
  at once.
- **Manage routes.** Delays, suspensions and two-bus service, plus a route's days, timetable runs,
  stops and line. The line can be edited as GeoJSON and snapped to the roads.
- **Run the fleet.** Which tracker each bus reports through, and moving a bus to cover a breakdown.
- **Reach riders.** Alerts sent as notifications, the city's events calendar, places and fares.
- **Fix stops in the field.** Standing at a pole with a phone, a stop's position is measured by GPS
  and saved.

| Sign in | Network map |
|---|---|
| <img src="./docs/images/admin/sign-in.jpg" width="420"> | <img src="./docs/images/admin/home.jpg" width="420"> |

| Routes | A route's operations |
|---|---|
| <img src="./docs/images/admin/routes.jpg" width="420"> | <img src="./docs/images/admin/route-operations.jpg" width="420"> |

| Runs and stops | Buses |
|---|---|
| <img src="./docs/images/admin/route-runs.jpg" width="420"> | <img src="./docs/images/admin/buses.jpg" width="420"> |

| Rider alerts | Events |
|---|---|
| <img src="./docs/images/admin/broadcast.jpg" width="420"> | <img src="./docs/images/admin/events.jpg" width="420"> |

| Fix a pole, on a phone |
|---|
| <img src="./docs/images/admin/fix-a-pole.png" width="260"> |

---

## Tech stack

| Concern | Choice |
| --- | --- |
| Screens | React Native components rendered with React Native Web |
| Build | Vite, React 19 |
| Navigation | React Router, behind an expo-router compatible layer |
| Mapping | Mapbox GL JS, behind an @rnmapbox/maps compatible layer |
| Location | Browser Geolocation API |
| Backend | Firebase Firestore, Firebase Auth (anonymous) |
| Vehicle positions | `liveBuses/current` in Firestore, written by a scheduled function |
| Local cache | localStorage, behind an AsyncStorage compatible layer |
| Icons | Material Symbols |

---

## Getting started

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

---

## Environment variables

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

---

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

---

## Architecture notes

**Journey planning runs on device.** Each route's runs are turned into a timetable of
trips, and a RAPTOR search finds the earliest arrival with up to two changes, plus
alternatives with less walking or no road crossing. Trips riding the same buses count as
one, so the options are genuinely different journeys. See `src/utils/navigation.js` and
[the trip planner guide](docs/trip-planner.md).

**Position tracking uses the rider's own location.** Progress through a journey is measured
by comparing the rider's location against the waypoints of the current leg, not against
vehicle positions, which update less frequently. Advancing to the next leg requires
several independent conditions, so a single inaccurate reading cannot skip a leg.

**Boarding is inferred, not asked.** Whether a rider is aboard is derived from sustained
vehicle speed or from having been carried past stops. The confirmation control corrects
that inference rather than driving it, so a rider who interacts with nothing still sees
correct information.

**Transit data is fetched only when it changes.** Routes, stops and buses are saved on
the phone. Every edit on the dashboard moves `system/transitVersion`, and the app listens
to that one small document; when it is newer than the saved copy the app fetches fresh
data, so a change still arrives within seconds without every rider re-reading every
route each day. Fares follow the same pattern through `faresUpdated`. Fetches go to the
server directly, so an offline request fails and the saved copy is kept, rather than
being replaced by an empty cache.

**Bus positions come from one shared document.** The `pollBusPositions` scheduled
function reads the bus tracker feeds set up on the dashboard's Buses page and writes
`liveBuses/current`; every phone listens to that document instead of polling the
trackers itself.

**Times are worked out, not stored.** Every time a rider sees comes from each route's
runs and days and each stop's offset, so one change on the dashboard updates every time
that depends on it. See [the bus times guide](docs/schedule.md).

### How the web build works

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

---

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

---

## Related projects

| Project | Purpose |
| --- | --- |
| `Mobile/HCTGoLive` | The rider application for iOS and Android that these screens come from |
| `Admin/hctadmin` | Dispatch dashboard for routes, alerts, events, places, fares and fleet monitoring |

All three share one Firebase project and one data model.
