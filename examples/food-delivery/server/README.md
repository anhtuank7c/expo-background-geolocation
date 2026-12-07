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
- **High-frequency geodata, handled sanely.** Every fix is persisted to PostGIS
  first (the trip history is the source of truth), then a derived tracking
  snapshot is fanned out to subscribed customers — throttled and coalesced per
  order so a 1 Hz (or faster) driver stream never floods the map.
- **Geospatial queries that scale.** Locations are `geography(Point, 4326)` with
  GiST indexes; "nearest available driver" is a PostGIS KNN (`<->`) search.

## Architecture

```
src/
  domain/          entities, value objects, ports (interfaces) — no I/O
  application/     use cases + ETA service — orchestration, depends only on ports
  infrastructure/  adapters: Postgres repositories, Socket.IO gateway, JWT, config
  interfaces/      delivery: Express routes/middleware/DTOs, the WS gateway wiring
  composition.ts   the one place that knows every concrete class and wires the graph
  main.ts          process lifecycle (http + socket.io + migrate + shutdown)
```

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

`typecheck`, `lint`, and `test` (14 unit tests: ETA, coordinates, the
library-payload DTO mapper) all pass, and the **full ingest → persist → broadcast
path has been exercised against real PostGIS** via `npm run simulate` (fixes
written as geography, driver last-location denormalised, KNN proximity query
confirmed).

## Production notes (intentionally out of scope here)

- **ETA** is a straight-line fallback; swap `EtaEstimator` for a routing engine
  (OSRM / Valhalla / Mapbox) behind the same interface.
- **Scale-out** fan-out needs a Socket.IO adapter (Redis) so broadcasts reach
  clients across instances; the `TrackingBroadcaster` port is the seam.
- **Auth** is a demo JWT mint; wire `/auth/*` to a real identity provider. The
  library's `authorization` auto-refresh pairs with a `refreshUrl` here.
