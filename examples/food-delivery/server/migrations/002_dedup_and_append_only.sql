-- High-throughput hardening of the location history.
--
-- 1. Idempotency. The library retries a batch if the network drops after the
--    server committed — add the per-fix uuid and dedupe on it, so a retried
--    batch inserts nothing the second time.
-- 2. Append-only writes. The per-fix GiST index earned its keep only for a
--    "fixes near a point" query the app never runs (history is read by driver /
--    order / time). Dropping it removes index maintenance from the hot write
--    path; the driver/order/time btree indexes stay.

ALTER TABLE location_fixes ADD COLUMN IF NOT EXISTS uuid TEXT;

-- NULLs are distinct by default, so legacy/absent uuids never collide; real
-- uuids dedupe. ON CONFLICT (uuid) DO NOTHING targets this index.
CREATE UNIQUE INDEX IF NOT EXISTS location_fixes_uuid_uk ON location_fixes (uuid);

DROP INDEX IF EXISTS location_fixes_geog_gix;
