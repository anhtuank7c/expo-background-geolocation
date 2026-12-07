-- Friend location-sharing schema (PostGIS).
-- Presence is the hot read model (one row per user); history is append-only and
-- deduped on the library's per-fix uuid. Positions are geography(Point,4326) so
-- "friends near me" is a KNN query.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id      TEXT PRIMARY KEY,
  handle  TEXT UNIQUE NOT NULL,
  name    TEXT NOT NULL,
  color   TEXT NOT NULL,
  sharing TEXT NOT NULL DEFAULT 'live' CHECK (sharing IN ('live', 'ghost'))
);

CREATE TABLE IF NOT EXISTS friendships (
  id           TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users (id),
  addressee_id TEXT NOT NULL REFERENCES users (id),
  status       TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at   TIMESTAMPTZ NOT NULL,
  CHECK (requester_id <> addressee_id)
);

-- One relationship per unordered pair (canonical ordering), so A→B and a later
-- B→A cannot both exist.
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_uk
  ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX IF NOT EXISTS friendships_addressee_ix ON friendships (addressee_id, status);
CREATE INDEX IF NOT EXISTS friendships_requester_ix ON friendships (requester_id, status);

CREATE TABLE IF NOT EXISTS places (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users (id),
  name          TEXT NOT NULL,
  center        geography(Point, 4326) NOT NULL,
  radius_metres DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS places_user_ix ON places (user_id);

CREATE TABLE IF NOT EXISTS user_presence (
  user_id      TEXT PRIMARY KEY REFERENCES users (id),
  location     geography(Point, 4326),
  battery      DOUBLE PRECISION,
  is_moving    BOOLEAN NOT NULL DEFAULT FALSE,
  sharing      TEXT NOT NULL DEFAULT 'live',
  last_seen_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS user_presence_location_gix ON user_presence USING GIST (location);

CREATE TABLE IF NOT EXISTS location_history (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users (id),
  uuid            TEXT,
  geog            geography(Point, 4326) NOT NULL,
  accuracy        DOUBLE PRECISION,
  speed           DOUBLE PRECISION,
  heading         DOUBLE PRECISION,
  battery         DOUBLE PRECISION,
  is_moving       BOOLEAN NOT NULL DEFAULT TRUE,
  event           TEXT,
  geofence_id     TEXT,
  geofence_action TEXT,
  recorded_at     TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent ingest: a retried batch inserts nothing the second time.
CREATE UNIQUE INDEX IF NOT EXISTS location_history_uuid_uk ON location_history (uuid);
CREATE INDEX IF NOT EXISTS location_history_user_recorded_ix
  ON location_history (user_id, recorded_at DESC);
