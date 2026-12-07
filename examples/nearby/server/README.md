# Nearby — location-sharing server

An Express + PostGIS + Socket.IO + Redis backend that ingests continuous location
from [`expo-background-geolocation`](../../..) and fans **presence** out across a
**friend graph** in real time — the server half of the friend location-sharing
example (think a self-hosted Zenly/Bump).

It is deliberately small but structured the way a real service would be:
**ports-and-adapters (hexagonal) clean architecture**, TypeScript `strict`,
ESLint + Prettier, validated config, and a verified end-to-end path.

## What it demonstrates

- **The library's HTTP sync contract**, consumed for real. The app points
  `BackgroundGeolocation` at `POST /api/v1/tracking/batch` with
  `authorization.accessToken`; the server accepts the `batchSync` wire shape
  (`{ "location": [ … ] }` under the configured `httpRootProperty`) with a
  `Bearer` token, and the user identity comes from the token, never the body.
- **Many-to-many fan-out across a social graph.** Every user has a room named
  after them; a friend's socket joins that room, so publishing a user's presence
  to their own room reaches exactly their friends. Room membership is derived
  server-side from the accepted-friend graph — **a client cannot subscribe to
  someone who hasn't accepted them.** That is the privacy guarantee, enforced in
  code rather than by convention.
- **Presence, not just dots.** Each update carries position, battery,
  moving/stopped, and last-seen — coalesced per user (leading + trailing edge) so
  an all-day stream never floods a friend's map.
- **Ghost mode.** A user can pause sharing; the server keeps the true position
  stored (so resuming is instant) but **masks coordinates at every viewer
  boundary** — the socket serializer and the friends list — and drops the user
  from the proximity index. A paused user reveals nothing but "last seen".
- **Places as geofences.** A user's Home/Work is monitored on the device; a
  crossing uploads as a geofence event and becomes a friend-facing "arrived /
  left" event — fanned out even while the app is backgrounded, because the
  library persists and uploads with no JS alive.
- **Geospatial "who's nearby".** Among the friend graph only — PostGIS KNN
  (`<->`) or a Redis `GEOSEARCH` in scale-out mode.
- **Horizontal scale-out (opt-in).** With `REDIS_URL` set the server switches to
  adapters that make N instances behind a load balancer correct — see below.

## Two throughput modes

Selected by whether `REDIS_URL` is set; the use cases don't change, only the
adapters wired in the composition root.

| Concern | Single-node default | Scale-out (`REDIS_URL` set) |
|---|---|---|
| Realtime fan-out | Socket.IO in-process rooms | **Socket.IO Redis adapter** — an emit on any instance reaches every friend's socket, wherever they connected |
| Presence / latest position | `user_presence` row (PostGIS, GiST) | **Redis hash + GEO** — keeps per-update churn off the primary |
| Ingest → processing | inline in the request | **Redis Streams** — `submit` enqueues and acks fast; a consumer-group worker drains it, so a spike is absorbed by the stream, not back-pressured onto HTTP |
| "Who's nearby" | PostGIS KNN | **Redis `GEOSEARCH`** |
| History writes | append-only INSERT, `ON CONFLICT (uuid)` | same |

Both modes are verified here (see below). Idempotency and append-only history
apply to both.

## Architecture

```
src/
  domain/          entities, value objects, ports (interfaces) — no I/O
  application/     use cases + the ingest-pipeline seam — depends only on ports
  infrastructure/  adapters: Postgres repos, Redis (hash/GEO/streams/adapter),
                   Socket.IO gateway, JWT, config
  interfaces/      delivery: Express routes/middleware/DTOs
  composition.ts   the one place that knows every concrete class; picks adapters by config
  main.ts          process lifecycle (http + socket.io + redis + migrate + shutdown)
```

The scale-out adapters all sit behind ports (`PresenceStore`, `IngestPipeline`,
`PresenceBroadcaster`), so turning Redis on is a wiring choice in
`composition.ts` — no use case knows whether it is running on one node or fifty.
The dependency rule points inward: `domain` knows nothing; `application` depends
only on `domain` ports; `infrastructure`/`interfaces` implement them.

## Run it

Requires Docker. Node 20+ only needed for the simulator / local dev.

### Everything in Docker (fastest)

From `examples/nearby`, one command builds the server image and starts it with
PostGIS + Redis; migrations run on startup:

```sh
docker compose up -d --build     # http://localhost:4100
curl localhost:4100/health       # {"status":"ok"}
```

Then drive it end-to-end with two simulated friends (from this directory):

```sh
npm install
npm run simulate   # creates Alice & Bob, friends them, streams Alice's walk,
                   # fires an "arrived at Home" event, toggles ghost mode, and
                   # prints what Bob's watching socket receives
```

### Local dev (server from source, DB + Redis in Docker)

```sh
cd ..
docker compose up -d db redis
cd server
cp .env.example .env
npm install
npm run migrate
npm run dev        # http://localhost:4100, reloads on change
```

## HTTP API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET`  | `/health` | — | Liveness |
| `POST` | `/api/v1/auth/login` | — | Demo login (handle + name) → JWT + user |
| `GET`  | `/api/v1/me` | user | The signed-in user |
| `PATCH`| `/api/v1/me/sharing` | user | Flip live ↔ ghost |
| `GET`  | `/api/v1/friends` | user | Friends + their current presence |
| `GET`  | `/api/v1/friends/nearby` | user | Friends within a radius (KNN / GEO) |
| `GET`  | `/api/v1/friends/requests` | user | Incoming friend requests |
| `POST` | `/api/v1/friends/requests` | user | Send a request (by handle) |
| `POST` | `/api/v1/friends/requests/:id/accept` | user | Accept a request |
| `GET`/`POST`/`DELETE` | `/api/v1/places[/:id]` | user | Manage places (geofences) |
| `POST` | `/api/v1/tracking/batch` | user | **The library's upload endpoint** |

## Realtime (Socket.IO)

Connect with `auth: { token: <jwt> }`. On connect the server joins the socket to
every accepted friend's room and replays their presence, so a client never starts
with a blank map. Events:

- `presence:update` — `{ userId, name, color, coords|null, battery, isMoving, sharing, lastSeenAt }` (coords are `null` for a ghost friend)
- `place:event` — `{ userId, name, placeName, action: 'arrive'|'leave', at }`
- `friend:request` — delivered to the addressee's private inbox room

The client emits `resync` after accepting a request to re-join rooms.

## Scripts

`dev` · `build` · `start` · `migrate` · `simulate` · `typecheck` · `lint` ·
`format` · `test`.

## Verified

`typecheck`, `lint`, and `test` (15 unit tests: coordinates, the library-payload
DTO mapper, the ingest use case incl. ghost masking + place events, the presence
serializer) all pass. Both modes were run against the real stack here:

- **Single-node / scale-out**: full ingest → persist → presence fan-out → place
  event → ghost toggle via `npm run simulate`.
- **Cross-instance**: two server instances sharing Redis + Postgres — a friend
  (Bob) watching on instance B received an update ingested by another user
  (Alice) on instance A.
- **uuid idempotency**: a re-sent batch inserts exactly one row.
- Redis **GEO** populated with live positions; ghost users removed from it.

## Production notes (what a real deployment still adds)

- **Per-friend sharing & blocking**: ghost here is global; a real app scopes
  sharing per friend and supports muting/blocking. The friend-graph port is the
  seam to add it behind.
- **Time-series history** should be partitioned by `recorded_at` (native
  partitioning or TimescaleDB) with a retention policy.
- **Dead-letter** handling: the stream worker currently drops a poison message
  after logging; route it to a dead-letter stream instead.
- **Bulk writes**: swap the multi-row INSERT for `COPY` on large backlog flushes,
  and add statement timeouts + pool tuning.
- **Auth** is a demo JWT mint; wire `/auth/*` to a real identity provider. The
  library's `authorization` auto-refresh pairs with a `refreshUrl` here.
- **Abuse & privacy**: rate-limit requests, cap friend counts, and consider
  coarsening or expiring stored precise history — location data is sensitive.
