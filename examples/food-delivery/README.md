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
| [`server/`](./server) | Express + PostGIS + Socket.IO, clean architecture, TS strict; **opt-in Redis scale-out** (adapter + GEO + Streams + shared cache) | ✅ typecheck, lint, 16 tests; **both modes run against the real stack** — single-node against PostGIS, and scale-out verified **cross-instance** (two servers sharing Redis), with uuid idempotency confirmed |
| [`app/`](./app) | One Expo app = driver **or** customer; Redux Toolkit + Socket.IO | ⚠️ **typechecks** (`tsc`, real toolchain); **not yet built/run on a device** |

The honesty split is deliberate and matches the repo's rule: the server is
exercised here and the app typechecks, but the app's native paths have not been
run, so they are marked unverified until someone does `npx expo run:ios` /
`run:android`.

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

## What each piece demonstrates

- **Driver** → the library configured for real delivery: batched, authenticated
  uploads to the server; foreground-service notification; honest force-quit
  stance.
- **Server** → how to receive high-frequency geodata (persist first + idempotent
  on `uuid`, throttled fan-out), store it geospatially (PostGIS `geography`, KNN
  dispatch), and relay it live — behind ports, so setting `REDIS_URL` swaps in a
  horizontally-scalable path (Socket.IO Redis adapter, Redis GEO, Redis Streams
  ingest, shared snapshot cache) without touching a use case.
- **Customer** → Redux Toolkit for server cache + live socket state, a memoised
  live map + ETA, and an iOS Live Activity extension point.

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
