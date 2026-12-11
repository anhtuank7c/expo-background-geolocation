# Food-delivery live tracking — a real-world example

An end-to-end example of using `expo-background-geolocation` the way a food
delivery product would, with the full order lifecycle: a **customer** places an
order (its drop-off is the phone's real GPS), a **driver** picks it off a
dispatch feed and starts streaming background location as they move, a **server**
ingests the fixes and derives ETAs, and the **customer** watches the driver move
along a live route on a MapLibre map. The driver also gets a native live-tracking
surface: on iOS a **Live Activity** (status, a counting-down ETA and
distance-to-drop-off on the lock screen, and the Dynamic Island on iPhone 14 Pro
and later), and on **Android 16+** the equivalent **Live Update** — a promoted
ongoing notification with a `ProgressStyle` progress bar, a counting-down ETA and
a status-bar chip. It exercises the library's HTTP-sync surface for real —
`batchSync`, `httpRootProperty`, and JWT `authorization`.

```
          ┌─────────────┐   batch POST (Bearer JWT)    ┌──────────────┐
          │  Driver app  │ ───────────────────────────▶ │              │
          │ (this library)│  /api/v1/tracking/batch      │    Server    │
          └─────────────┘   { "location": [ … ] }       │ Express +    │
                                                         │ PostGIS +    │
          ┌─────────────┐   Socket.IO tracking:update   │ Socket.IO    │
          │ Customer app │ ◀─────────────────────────── │              │
          │ (live map)   │   { coords, eta, … }          └──────────────┘
          └─────────────┘
```

## Two parts

| | What | Verified |
|---|---|---|
| [`server/`](./server) | Express + PostGIS + Socket.IO, clean architecture, TS strict; **opt-in Redis scale-out** (adapter + GEO + Streams + shared cache) | ✅ typecheck, lint, 16 tests; **both modes run against the real stack** — single-node against PostGIS, and scale-out verified **cross-instance** (two servers sharing Redis), with uuid idempotency confirmed |
| [`app/`](./app) | One Expo app = driver **or** customer; Redux Toolkit + Socket.IO + MapLibre map + iOS Live Activity | ⚠️ **builds and launches as a standalone Release on real devices** — Android (Redmi Note 8 Pro) and a physical iPhone; the order → accept → track flow is wired and its API path is verified over a public tunnel. The on-device **UI walk-through** — driver accepting, the customer's live route redrawing, and the Live Activity rendering on the lock screen — is the remaining **manual** verification (the walk test below). |

The honesty split is deliberate and matches the repo's rule: the server is
exercised here, and the app now **builds and launches as a signed standalone
Release on both a real Android device and a physical iPhone** (the Live Activity
extension is embedded and the app boots with it). What is *not* yet
visually confirmed by a human is the full UI loop end to end — a driver tapping
Accept, the route redrawing on the customer's map as the driver walks, and the
Live Activity appearing on the lock screen. That is the walk test, and until
someone runs it those UI behaviours stay unverified.

## Quick start

The whole backend — PostGIS **and** the server (migrations run on startup) —
comes up with one command:

```sh
docker compose up -d --build        # PostGIS + Redis + server on http://localhost:4000
curl localhost:4000/health          # {"status":"ok"}
```

The Docker stack runs in **scale-out mode** (Redis on). To run the single-node
Postgres/in-memory path instead, comment out `REDIS_URL` in `docker-compose.yml`.

See the whole pipeline without a phone — a simulated driver streams a route and a
customer socket prints live updates:

```sh
cd server && npm install && npm run simulate
```

Then run the app (a dev build; needs the server reachable) — see
[`app/README.md`](./app/README.md):

```sh
cd ../app && npm install && npx expo run:ios
```

### Developing the server itself

Run just the database in Docker and the server from source with reload:

```sh
docker compose up -d db
cd server && cp .env.example .env && npm install && npm run dev
```

## The order lifecycle

The demo runs the flow a real delivery product would, driven entirely by the
driver's **real GPS**:

1. **Customer places an order.** The drop-off is the customer phone's current
   location; a restaurant is offset a few hundred metres away. The order is
   created `pending` with no driver.
2. **Driver goes online and accepts.** The driver app polls a dispatch feed
   (`GET /api/v1/orders/available`), shows each pending order with its distance
   to pickup, and claims one with `POST /api/v1/orders/:id/accept`. On cold start
   the driver's in-flight order is recovered via `GET /api/v1/orders/active`.
3. **Driver moves.** `expo-background-geolocation` streams fixes; the app batches
   them to `POST /api/v1/tracking/batch` with the driver's JWT. The driver walks
   the order through `assigned → picked_up → en_route → delivered`.
4. **Everyone watches live.** The server round-trips each fix into a
   `TrackingSnapshot` (remaining distance, ETA) and fans it out over Socket.IO to
   the order room. The customer map draws the planned route plus the **travelled
   trail**; the driver's **iOS Live Activity** shows the same ETA/distance on the
   lock screen.
5. **Delivered.** Advancing to `delivered` (or the driver going offline) ends the
   Live Activity and clears the room.

## Run it on real phones — the walk test

Metro only serves a dev build over Wi-Fi, which is no good for walking outdoors.
For a real test, build **standalone Release** apps (embedded JS bundle, no Metro)
and point them at the server through a **public HTTPS tunnel** so the phones reach
it over cellular.

```sh
# 1. Backend up (PostGIS + server).
docker compose up -d --build

# 2. Expose the server to the internet. Copy the printed *.trycloudflare.com URL.
cloudflared tunnel --url http://localhost:4000

# 3. Build + install standalone Release, baking the tunnel URL into the bundle.
cd app
#   Android (e.g. the customer phone):
EXPO_PUBLIC_API_URL=https://<your>.trycloudflare.com npx expo run:android --variant release
#   iOS (the driver phone — Live Activity lives here):
EXPO_PUBLIC_API_URL=https://<your>.trycloudflare.com npx expo run:ios --configuration Release
```

Then:

1. **Customer phone** → open the app, place an order (uses its real GPS).
2. **Driver phone (iOS)** → Go online → Accept the order → start walking. **Lock
   the phone** to see the Live Activity on the lock screen; advance the status as
   you go.
3. **Customer phone** → watch the driver move along the live route with a
   counting ETA.

Notes and gotchas, all learned building this:

- The quick-tunnel URL is **ephemeral** — it changes each run, and it is baked
  into the build, so rebuild the apps whenever it changes. Keep the Mac awake:
  if the server or tunnel stops, both apps lose the backend.
- A **free Apple ID** signs the iOS build; it expires in ~7 days and needs a
  second App ID for the Live Activity widget extension (both auto-registered with
  `xcodebuild … -allowProvisioningUpdates`).
- The **Dynamic Island** needs an iPhone 14 Pro or later; on older iPhones the
  Live Activity still shows on the lock screen and as a banner.
- Android Release builds keep R8 minification **on** (the Expo default). The
  library ships consumer ProGuard keep rules for the WorkManager/Room classes it
  loads reflectively, so a minified release does not crash at launch — verified
  here with R8 full mode. (Earlier builds of this example disabled minification
  to dodge that crash; the keep rules make that workaround unnecessary.)
- To hand a driver a pending order without a second phone, seed one via the API:
  `POST /api/v1/auth/customer {"name":"Demo"}` for a token, then
  `POST /api/v1/orders` with `restaurant`/`dropoff` lat-lngs near you.

## iOS Live Activity, under the hood

The Live Activity is built with [`@bacons/apple-targets`](https://github.com/EvanBacon/expo-apple-targets):

- `app/targets/widget/` — the widget-extension target: the `ActivityConfiguration`
  (lock-screen banner + Dynamic Island) and the shared `DeliveryActivityAttributes`.
- `app/modules/live-activity/` — a local Expo module bridging `start` / `update` /
  `end` over ActivityKit to JS (no-op on Android and pre-iOS-16.2).
- `app.json` adds the `@bacons/apple-targets` plugin and
  `ios.infoPlist.NSSupportsLiveActivities`.

## Android Live Update, under the hood

Android 16 (API 36) added **Live Updates** — promoted ongoing notifications that
surface as a status-bar chip and on the lock screen, the platform's answer to iOS
Live Activities. The driver's Android counterpart lives in a second local module:

- `app/modules/live-update/` — a Kotlin Expo module that posts a promoted ongoing
  notification built with `Notification.ProgressStyle` (a route progress bar + a
  tracker icon), `setRequestPromotedOngoing(true)`, a `setShortCriticalText` ETA
  chip, and a chronometer counting down to arrival. It declares
  `POST_PROMOTED_NOTIFICATIONS` and gates everything on API 36 +
  `NotificationManager.canPostPromotedNotifications()`; below that it no-ops.

`src/services/liveActivity.ts` is the one cross-platform seam: it maps order
status + the live snapshot onto whichever backend the platform has — the iOS Live
Activity or the Android Live Update — and `DriverScreen` begins it on an active
delivery, refreshes it on each fix, and ends it on delivery.

### Verification status (honest)

The Android Live Update is **built and integrated, not yet seen rendering**. It
compiles against API 36, autolinks, merges its permissions into the APK, and the
app installs, launches and runs on an **Android 16+ runtime** (an API 37
emulator). What is **not** verified is the promoted notification actually drawing
during a live delivery: driving a full delivery on the emulator was blocked by the
library's "allow all the time" permission redirect plus the software-GPU
emulator's instability, and the only physical Android device on hand is **API 30**
(Android 11), which predates Live Updates and shows the ordinary ongoing
tracking notification instead. Treat the on-screen render as pending a real
Android 16+ device — the same bar as the iOS lock-screen render.

## What each piece demonstrates

- **Driver** → the library configured for real delivery: batched, authenticated
  uploads to the server; foreground-service notification; honest force-quit
  stance. Plus a dispatch feed (accept a pending order, recover the active one on
  cold start) and a native live-tracking surface driven off the live fixes — an
  iOS Live Activity or an Android 16+ Live Update.
- **Server** → how to receive high-frequency geodata (persist first + idempotent
  on `uuid`, throttled fan-out), store it geospatially (PostGIS `geography`, KNN
  dispatch), and relay it live — behind ports, so setting `REDIS_URL` swaps in a
  horizontally-scalable path (Socket.IO Redis adapter, Redis GEO, Redis Streams
  ingest, shared snapshot cache) without touching a use case.
- **Customer** → Redux Toolkit for server cache + live socket state, and a
  memoised MapLibre live map that redraws the planned route and the driver's
  travelled trail against a counting ETA.

## What this example is not

It is a faithful, runnable example — not a turnkey production backend. The
architecture is production-shaped (ports make the adapters swappable, and the
scale-out path is real and verified cross-instance), but a real deployment still
adds, deliberately left out to keep the example readable:

- **Time-series history** partitioned by time (native partitioning or
  TimescaleDB) with a retention policy, rather than one ever-growing table.
- **Dead-letter handling** for the ingest stream — the worker currently drops a
  poison message after logging it.
- **Bulk writes** (`COPY` for large backlog flushes) plus statement timeouts and
  pool tuning.
- **Real identity** behind `/auth/*` (the demo mints JWTs); pair it with the
  library's `authorization` auto-refresh via a `refreshUrl`.
- **A routing-engine ETA** (OSRM / Valhalla / Mapbox) in place of the
  straight-line `EtaEstimator`.

The [`server/` README](./server/README.md) expands on each. The point of the
example is to show the shape and the seams, honestly — including where it stops.

See each folder's README for detail.
