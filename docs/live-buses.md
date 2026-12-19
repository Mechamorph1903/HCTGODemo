# Live buses

How a bus's real position gets from its tracker onto a rider's map, and what the app does when it
can't. The phone side is `src/context/BusPositionsContext.tsx`; the server side is the
`pollBusPositions` function in `Admin/hctadmin/functions/index.js`.

## From tracker to phone

1. **The trackers** report to one or more feeds, set up by a super admin on the dashboard's **Buses**
   page (the `busFeeds` collection). Each feed is an ArcGIS layer or a plain JSON address.
2. **`pollBusPositions`** runs every minute, Monday to Friday from 6 AM to 7:59 PM (the
   `schedule` line on `pollBusPositions` in `functions/index.js`). It reads every enabled feed and
   writes all positions into one document, `liveBuses/current`. It writes a heartbeat at least every
   60 seconds, even when nothing has moved. How each feed did is saved to `busFeedStatus/current`,
   which the Buses page shows.
3. **Every phone listens to that one document.** No phone talks to the trackers, so the load on them
   is the same however many riders there are, and no feed address ships inside the app.

## Which route a bus is on

A position only carries the tracker's name. The `buses` documents, edited on the Buses page, connect
it to a route (`resolveBusRoute` in `navigation.js`):

- Each bus has a `trackerName`, matching what its tracker reports.
- `homeRouteId` is the route it normally runs.
- `assignedRouteId`, if set, is today's change: a spare bus covering another route. It wins over the
  home route while that route is switched on.

A tracker with no matching bus document is not drawn, since there is no route to show it on. If buses
go missing from the map after a fleet change, check the tracker names on the Buses page first.

A route set to run at the weekend gets no live positions until that schedule is widened, since the
poller is not running then. Its timetable times still show.

## When to expect buses

The app only listens during service hours: the widest window across the routes in service that day,
with 15 minutes of slack either side (`SERVICE_SLACK_MIN`), so a bus finishing its last loop does not
vanish. Outside that window, or while dispatch has halted service, it does not listen at all.

## When something is wrong

- **Old positions are hidden.** Positions older than 2.5 minutes (`STALE_AFTER_MS`) are not drawn,
  because a stopped poller would otherwise look exactly like buses standing still.
- **"Live bus locations aren't showing"** appears on Home, a route page and a running trip when buses
  are expected but none arrive within 45 seconds (`LIVE_GRACE_MS`). It tells riders the times on
  screen are the timetable's and still worth going by. The usual causes are a tracker feed being
  down (check the Buses page status), the poller having stopped, or the bus list being missing.

## Arrival estimates

A favourite stop shows the live estimate when a bus on that route is tracked, and the timetable's
next time otherwise. `estimateBusETA` finds the stop the bus is nearest and counts the minutes from
that stop's offset to the rider's stop, going round the loop if the bus has already passed. It is an
estimate from the timetable's spacing, not from traffic.
