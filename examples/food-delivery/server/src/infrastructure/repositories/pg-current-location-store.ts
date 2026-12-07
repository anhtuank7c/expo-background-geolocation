import type { Pool } from 'pg';
import type { LatLng } from '../../domain/coordinates';
import type { CurrentLocationStore, NearbyDriver } from '../../domain/ports';

interface NearbyRow {
  id: string;
  distance_metres: number;
}

/**
 * Default current-location store: the driver's position lives in
 * `drivers.last_location` (PostGIS). Fine for a single node; under high write
 * volume the Redis GEO adapter removes this churn from the primary.
 */
export class PgCurrentLocationStore implements CurrentLocationStore {
  constructor(private readonly pool: Pool) {}

  async record(driverId: string, point: LatLng, at: Date): Promise<void> {
    // Guard against an out-of-order (retried) older batch clobbering a newer fix.
    await this.pool.query(
      `UPDATE drivers
          SET last_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
              last_seen_at = $4
        WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at <= $4)`,
      [driverId, point.longitude, point.latitude, at],
    );
  }

  async nearest(point: LatLng, radiusMetres: number, limit: number): Promise<NearbyDriver[]> {
    const origin = `ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography`;
    const { rows } = await this.pool.query<NearbyRow>(
      `SELECT id, ST_Distance(last_location, ${origin}) AS distance_metres
         FROM drivers
        WHERE last_location IS NOT NULL
          AND ST_DWithin(last_location, ${origin}, $3)
        ORDER BY last_location <-> ${origin}
        LIMIT $4`,
      [point.longitude, point.latitude, radiusMetres, limit],
    );
    return rows.map((r) => ({ driverId: r.id, distanceMetres: Math.round(r.distance_metres) }));
  }
}
