# Food-delivery tracking server

An Express + PostGIS + Socket.IO backend that ingests driver location batches from
[`expo-background-geolocation`](../../..) and streams live driver tracking to
customers — the server half of the food-delivery example.

It is deliberately small but structured the way a real service would be:
**ports-and-adapters (hexagonal) clean architecture**, TypeScript `strict`,
ESLint + Prettier, validated config, and a verified end-to-end path.

## What it demonstrates

- **The library's HTTP sync contract**, consumed for real. The driver app points
  `BackgroundGeolocation` at `POST /api/v1/tracking/batch` with
  `authorization.accessToken`; the server accepts the `batchSync` wire shape
  (`{ "location": [ … ] }` under the configured `httpRootProperty`) with a
  `Bearer` token, and the driver identity comes from the token, never the body.
- **High-frequency geodata, handled sanely.** Every fix is persisted first (the
  trip history is the source of truth, deduped on the library's per-fix `uuid` so
  retries are idempotent), then a derived snapshot is fanned out to subscribed
  customers — throttled and coalesced per order so a fast driver stream never
  floods the map.
- **Geospatial queries that scale.** "Nearest available driver" is a PostGIS KNN
  (`<->`) search, or a Redis `GEOSEARCH` in scale-out mode.
- **Horizontal scale-out (opt-in).** With `REDIS_URL` set the server switches to
  adapters that make N instances behind a load balancer correct — see below.

## Two throughput modes

Selected by whether `REDIS_URL` is set; the use cases don't change, only the
adapters wired in the composition root.

| Concern | Single-node default | Scale-out (`REDIS_URL` set) |
|---|---|---|
| Realtime fan-out | Socket.IO in-process rooms | **Socket.IO Redis adapter** — an emit on any instance reaches every subscriber |
| Live driver position | `drivers.last_location` (PostGIS, GiST) | **Redis GEO** — keeps per-batch position churn off the primary |
| Ingest → processing | inline in the request | **Redis Streams** — `submit` enqueues and acks fast; a consumer-group worker drains it, so a spike is absorbed by the stream, not back-pressured onto HTTP |
| Latest-snapshot replay | in-memory map | **shared Redis cache** — a late joiner on any instance replays the last position |
| History writes | append-only INSERT, `ON CONFLICT (uuid)` | same |

Both modes are verified here (see below). Idempotency and append-only history
apply to both.

## Architecture

```
src/
  domain/          entities, value objects, ports (interfaces) — no I/O
  application/     use cases + ETA + the ingest-pipeline seam — depends only on ports
  infrastructure/  adapters: Postgres repos, Redis (GEO/streams/cache/adapter),
                   Socket.IO gateway, JWT, config
  interfaces/      delivery: Express routes/middleware/DTOs, the WS gateway wiring
  composition.ts   the one place that knows every concrete class; picks adapters by config
  main.ts          process lifecycle (http + socket.io + redis + migrate + shutdown)
```

The scale-out adapters all sit behind ports (`CurrentLocationStore`,
`SnapshotCache`, `IngestPipeline`, `TrackingBroadcaster`), so turning Redis on is
a wiring choice in `composition.ts` — no use case knows whether it is running on
one node or fifty.

The dependency rule points inward: `domain` knows nothing; `application` depends
only on `domain` ports; `infrastructure`/`interfaces` implement them. Swapping
Postgres for Redis, or Socket.IO for raw WebSockets, is a change to
`composition.ts` and one adapter — no use case changes.

## Run it

Requires Docker. Node 20+ only needed for the simulator / local dev.

### Everything in Docker (fastest)

From `examples/food-delivery`, one command builds the server image and starts it
with PostGIS; migrations run on startup:

```sh
docker compose up -d --build     # http://localhost:4000
curl localhost:4000/health       # {"status":"ok"}
```

Then drive it end-to-end with a simulated driver (from this directory):

```sh
npm install
npm run simulate   # logs in, creates+assigns an order, streams a route, and
                   # subscribes a customer socket to print live updates
```

### Local dev (server from source, DB in Docker)

```sh
cd ..
docker compose up -d db          # just PostGIS
cd server
cp .env.example .env
npm install
npm run migrate
npm run dev        # http://localhost:4000, reloads on change
```

`npm run simulate` stands in for a phone running the driver app: it streams the
exact payload the library sends. Expect `accepted=1 broadcast=true` per step and
`↳ live: … m left, ETA …s` lines from the subscribed customer socket.

## HTTP API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET`  | `/health` | — | Liveness + DB check |
| `POST` | `/api/v1/auth/driver` | — | Demo login → JWT (+ driver profile) |
| `POST` | `/api/v1/auth/customer` | — | Demo login → JWT (+ customer profile) |
| `POST` | `/api/v1/orders` | customer | Create an order |
| `POST` | `/api/v1/orders/:id/assign` | any | Assign a driver (dispatch) |
| `PATCH`| `/api/v1/orders/:id/status` | any | Advance the lifecycle |
| `GET`  | `/api/v1/orders/:id` | any | Order + latest tracking snapshot |
| `POST` | `/api/v1/tracking/batch` | driver | **The library's upload endpoint** |
| `GET`  | `/api/v1/drivers/nearby` | any | Nearest available drivers (PostGIS KNN) |

## Realtime (Socket.IO)

Connect with `auth: { token: <jwt> }`. A customer emits
`subscribe { orderId }` (authorized against order ownership) and receives
`tracking:update` events: `{ orderId, driverId, coords, heading, speed,
isMoving, remainingMetres, etaSeconds, recordedAt }`. The latest snapshot is
replayed on subscribe/reconnect so a late joiner is never left with a blank map.

## Scripts

`dev` · `build` · `start` · `migrate` · `simulate` · `typecheck` · `lint` ·
`format` · `test`.

## Verified

`typecheck`, `lint`, and `test` (16 unit tests: ETA, coordinates, the
library-payload DTO mapper, the stream fix codec) all pass. Both modes were run
against the real stack here:

- **Single-node**: full ingest → persist → broadcast against real PostGIS via
  `npm run simulate`.
- **Scale-out**: the same via the **Redis Streams** worker; a **cross-instance**
  test (two server instances sharing Redis + Postgres) confirmed a customer
  subscribed on instance B receives updates from a driver ingesting on instance
  A; **uuid idempotency** confirmed (a re-sent batch inserts one row, no
  duplicates); Redis **GEO** populated with live positions.

## Production notes (what a real deployment still adds)

- **ETA** is a straight-line fallback; swap `EtaEstimator` for a routing engine
  (OSRM / Valhalla / Mapbox) behind the same interface.
- **Time-series history** should be partitioned by `recorded_at` (native
  partitioning or TimescaleDB) with a retention policy; the per-fix GiST index is
  dropped (migration 002) because history is read by driver/order/time.
- **Dead-letter** handling: the stream worker currently drops a poison message
  after logging; route it to a dead-letter stream instead.
- **Bulk writes**: swap the multi-row INSERT for `COPY` on large backlog flushes,
  and add statement timeouts + pool tuning.
- **Auth** is a demo JWT mint; wire `/auth/*` to a real identity provider. The
  library's `authorization` auto-refresh pairs with a `refreshUrl` here.
