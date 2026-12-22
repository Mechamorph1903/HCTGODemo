# How data reaches the phone

Routes, stops, poles and buses come from Firestore, edited on the admin dashboard. The app keeps a
copy on the phone and only fetches again when the dashboard says something changed. The code is
`src/context/TransitDataContext.tsx`; the data model is in `Admin/hctadmin/SCHEMA.md`.

## The saved copy

On launch the app shows its saved copy straight away (`transitSnapshot.v3` in device storage), then
checks whether it is out of date. A first launch, or a copy more than a week old, fetches everything.

The key has a version number. When the shape of the saved data changes (v3 added poles), the number
goes up, so every phone fetches once instead of running for a week on a copy that is missing the new
part.

## How a change on the dashboard arrives

Every edit on the dashboard moves one small document, `system/transitVersion`. The app listens to that
document, on every launch and while it is open. When the version is newer than the saved copy, it
fetches fresh data, without every rider re-reading over four hundred documents every day.

A change made while the app is open is fetched once the dashboard has gone quiet for a minute
(`UPDATE_SETTLE_MS`). Each new change restarts that minute, so an editing session of many saves is one
fetch on each phone rather than one per save. A change made while the app was closed is fetched as soon
as it opens.

The week-old limit is only a safety net in case a change ever misses that signal.

Fares work the same way through `faresUpdated` on the same document, so the fares page needs no
listener of its own.

HCT's contact details (phone, email, address, websites and social pages, shown on the info page
and in settings) are one document, `system/contact`, kept the same way through `contactUpdated`.
Staff edit them under Contact on the dashboard's Info page.

A pole's photo is not in that copy, only its address (`photo.url` on the pole). The route page
downloads a photo the first time a rider taps that stop's name, and expo-image keeps it on the
phone from then on. A replaced photo has a new address, so it is fetched fresh. The dashboard
shrinks photos to about 1280 px before upload, a couple of hundred KB each.

## Rider feedback

The one thing riders send rather than read. The form (`src/app/feedback.tsx`) opens from Settings and
from the bottom of a route or trip, and saves one document in `feedback`: the message, what it is
about, and the route picked. Opened from a route page, that route starts picked. It leaves out the rider's name, account and trip
addresses. The app cannot read feedback back; staff see it on the dashboard's Rider Feedback page.

It is sent as a transaction so that with no signal it fails and says so, keeping the typed message.

## Offline

Fetches go straight to the server. Offline, a fetch fails outright and the saved copy is kept. It
used to use Firestore's own cache, which is empty at launch, and an offline launch came back with no
routes and saved that over the good copy. When the app is showing a copy because a refresh did not
land, a notice says how old it is (`StaleDataNotice`), since a stop closed this morning would still
be drawn as open.

## Bus documents

The bus list, which connects trackers to routes (see [Live buses](live-buses.md)), expires sooner
than the rest, after 6 hours. Without it no bus can be put on a route, so the app fetches it on its
own whenever it has expired, even if routes and stops are still current.

## Service halt

A halt called from the dashboard is one document the app listens to
(`src/context/ServiceStatusContext.tsx`). While it is on, the app shows the halt and stops expecting
buses. A missing or half-written document never halts anything: only an explicit "not running" does.
