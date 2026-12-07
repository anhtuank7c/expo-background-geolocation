# Food-delivery live tracking — a real-world example

An end-to-end example of using `expo-background-geolocation` the way a food
delivery product would: a **driver** app streams background location, a
**server** ingests it and derives ETAs, and a **customer** app watches the driver
move on a live map. It exercises the library's HTTP-sync surface for real —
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
| [`server/`](./server) | Express + PostGIS + Socket.IO, clean architecture, TS strict | ✅ typecheck, lint, 14 tests, **and the full ingest→persist→broadcast path run against real PostGIS** |
| [`app/`](./app) | One Expo app = driver **or** customer; Redux Toolkit + Socket.IO | ⚠️ **typechecks** (`tsc`, real toolchain); **not yet built/run on a device** |

The honesty split is deliberate and matches the repo's rule: the server is
exercised here and the app typechecks, but the app's native paths have not been
run, so they are marked unverified until someone does `npx expo run:ios` /
`run:android`.

## Quick start

```sh
# 1. Server + PostGIS
docker compose up -d
cd server && cp .env.example .env && npm install && npm run migrate && npm run dev

# 2. See the whole pipeline without a phone (simulated driver + customer socket)
npm run simulate

# 3. Or run the app (dev build; needs the server reachable) — see app/README.md
cd ../app && npm install && npx expo run:ios
```

## What each piece demonstrates

- **Driver** → the library configured for real delivery: batched, authenticated
  uploads to the server; foreground-service notification; honest force-quit
  stance.
- **Server** → how to receive high-frequency geodata (persist first, throttled
  fan-out), store it geospatially (PostGIS `geography`, KNN dispatch), and relay
  it live — behind ports so Postgres/Socket.IO are swappable.
- **Customer** → Redux Toolkit for server cache + live socket state, a memoised
  live map + ETA, and an iOS Live Activity extension point.

See each folder's README for detail.
