# Nearby — friend location sharing, in real time

An end-to-end example of using `expo-background-geolocation` for a **social**
use case: friends sharing their location continuously so they can see each other
on a live map and feel connected through the day (the category Zenly and Bump
made popular). It exercises the library's continuous-tracking and HTTP-sync
surface, plus **geofences** for "arrived at Home" events.

```
   ┌──────────────┐  batch POST (Bearer JWT)   ┌───────────────────┐
   │  Your phone   │ ─────────────────────────▶ │                   │
   │ (this library)│  /api/v1/tracking/batch    │      Server       │
   └──────────────┘  { "location": [ … ] }      │ Express + PostGIS │
                                                 │ + Socket.IO       │
   ┌──────────────┐   presence:update / …       │ + Redis (opt-in)  │
   │ Friend phones │ ◀────────────────────────── │                   │
   │ (live map)    │   { coords|null, battery,   └───────────────────┘
   └──────────────┘     moving, lastSeen, … }
```

The interesting shape here, versus a one-to-one tracking app, is **many-to-many
fan-out across a friend graph** with **privacy as a first-class concern**: you
only ever see friends who have accepted you, and ghost mode hides your position
without stopping your own tracking.

## Screenshots

<p align="center">
  <img src="docs/login.png" width="30%" alt="Sign in" />
  &nbsp;
  <img src="docs/map.png" width="30%" alt="A friend live on the map" />
  &nbsp;
  <img src="docs/ghost.png" width="30%" alt="Ghost mode — sharing paused" />
</p>

<p align="center"><em>Sign in · a friend live on the map (battery, moving, last-seen) · ghost mode hides the pin and shows "paused"</em></p>

> Captured on the iOS Simulator (iPhone 17) running against the live server — a
> second user streaming location is shown as the friend "Alice".

## Two parts

| | What | Verified |
|---|---|---|
| [`server/`](./server) | Express + PostGIS + Socket.IO, clean architecture, TS strict; **opt-in Redis scale-out** (adapter + hash/GEO + Streams) | ✅ typecheck, lint, 15 tests; **both modes run against the real stack** — presence fan-out, ghost masking, place events, and a **cross-instance** test (two servers sharing Redis) with uuid idempotency confirmed |
| [`app/`](./app) | One Expo app: sign in, friend graph, live map (MapLibre + OpenStreetMap, no API key), ghost toggle, places; Redux Toolkit + Socket.IO | ✅ **run on real Android + iOS devices** against the real server — sign-in, friend graph, live map with your own location, ghost; the iOS `CLMonitor` crash that blocked sharing is **fixed**. **Not rigorously measured on-device:** long-running background / suspended location delivery on iOS |

The honesty split is deliberate and matches the repo's rule. The server is
exercised here; the app's **viewer** path is verified running on **real Android
(Redmi Note 8 Pro) and iPhone** devices against the live server (sign-in, friend
graph, live map with your own location, ghost). Sharing starts on sign-in, and
the library's iOS geofence-monitor crash (`CLMonitor: "Monitor name is not
valid"`) that previously blocked it is **fixed**. What remains unverified:
long-running background / suspended location *delivery* on iOS has not been
rigorously measured on-device. See [`app/README.md`](./app/README.md).

## Quick start

The whole backend — PostGIS, Redis **and** the server (migrations run on
startup) — comes up with one command:

```sh
docker compose up -d --build        # PostGIS + Redis + server on http://localhost:4100
curl localhost:4100/health          # {"status":"ok"}
```

The Docker stack runs in **scale-out mode** (Redis on). To run the single-node
Postgres/in-memory path instead, comment out `REDIS_URL` in `docker-compose.yml`.

See the whole thing without a phone — two simulated friends, one watching the
other move, with a place event and a ghost-mode toggle:

```sh
cd server && npm install && npm run simulate
```

Then run the app (a dev build; needs the server reachable) — see
[`app/README.md`](./app/README.md):

```sh
cd ../app && npm install && npx expo run:ios
```

## What each piece demonstrates

- **Sharer** → the library configured for all-day sharing: moderate distance
  filter + motion-based stop detection (hardware idles while stationary),
  batched authenticated uploads, Home/Work registered as geofences.
- **Server** → how to fan presence out across a friend graph (room-per-user,
  membership derived from the graph so you can't watch a non-friend), persist
  first + dedupe on `uuid`, coalesce the stream, and — behind ports — swap in a
  horizontally-scalable path (Socket.IO Redis adapter, Redis hash + GEO, Redis
  Streams ingest) by setting `REDIS_URL`.
- **Viewer** → Redux Toolkit for server cache + live socket state, a memoised
  friend map, presence (battery / moving / last-seen), and a ghost toggle.

## Privacy & ghost mode

- You only ever receive a friend's location after they **accept** you; room
  membership is computed from the accepted-friend graph on the server, so the
  client cannot subscribe to anyone else.
- **Ghost mode** pauses sharing. The server keeps your true position stored (so
  resuming is instant) but masks the coordinates at every viewer boundary and
  removes you from the "who's nearby" index — friends see only "paused · last
  seen".
- All demo data is fake users and **generic San Francisco coordinates**.

## What this example is not

A faithful, runnable example — not a turnkey social network. A real deployment
still adds per-friend sharing & blocking, time-series history partitioning +
retention, a dead-letter stream for poison messages, bulk `COPY` writes, real
identity behind `/auth/*`, and rate-limiting/abuse controls. Location data is
sensitive; the [`server/` README](./server/README.md) expands on each. The point
of the example is to show the shape and the seams, honestly — including where it
stops.

See each folder's README for detail.
