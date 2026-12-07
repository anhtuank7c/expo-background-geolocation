-- Food-delivery tracking schema (PostGIS).
-- Locations are stored as geography(Point, 4326) so distance is in metres and
-- KNN (`<->`) uses a GiST index — the dispatch "nearest available driver" query
-- and any proximity work stay fast as the fleet and the fix history grow.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS drivers (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  vehicle       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'available'
                CHECK (status IN ('offline', 'available', 'on_trip')),
  last_location geography(Point, 4326),
  last_seen_at  TIMESTAMPTZ
);

-- KNN over available drivers' last known position.
CREATE INDEX IF NOT EXISTS drivers_last_location_gix
  ON drivers USING GIST (last_location);

CREATE TABLE IF NOT EXISTS customers (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id          TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers (id),
  driver_id   TEXT REFERENCES drivers (id),
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','assigned','picked_up','en_route','delivered','cancelled')),
  restaurant  geography(Point, 4326) NOT NULL,
  dropoff     geography(Point, 4326) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL
);

-- One active (non-terminal) order per driver at a time. Partial unique index so
-- a driver can have many past orders but only one in flight.
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_active_per_driver
  ON orders (driver_id)
  WHERE driver_id IS NOT NULL AND status IN ('assigned', 'picked_up', 'en_route');

CREATE TABLE IF NOT EXISTS location_fixes (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  driver_id          TEXT NOT NULL REFERENCES drivers (id),
  order_id           TEXT REFERENCES orders (id),
  geog               geography(Point, 4326) NOT NULL,
  accuracy           DOUBLE PRECISION,
  speed              DOUBLE PRECISION,
  heading            DOUBLE PRECISION,
  odometer           DOUBLE PRECISION,
  is_moving          BOOLEAN NOT NULL DEFAULT TRUE,
  activity_type      TEXT,
  battery_level      DOUBLE PRECISION,
  event              TEXT,
  recorded_at        TIMESTAMPTZ NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS location_fixes_driver_recorded_ix
  ON location_fixes (driver_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS location_fixes_order_recorded_ix
  ON location_fixes (order_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS location_fixes_geog_gix
  ON location_fixes USING GIST (geog);
