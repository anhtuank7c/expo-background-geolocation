import type { Pool } from 'pg';
import type { LocationFix } from '../../domain/entities';
import type { LocationHistoryRepository } from '../../domain/ports';

const COLUMNS_PER_ROW = 13;

/**
 * Append-only history of every fix. One multi-row INSERT per batch; the unique
 * index on `uuid` makes a retried upload a no-op (`ON CONFLICT DO NOTHING`), so
 * the library's at-least-once delivery does not create duplicates.
 */
export class PgLocationHistoryRepository implements LocationHistoryRepository {
  constructor(private readonly pool: Pool) {}

  async insertBatch(fixes: LocationFix[]): Promise<void> {
    if (fixes.length === 0) return;

    const values: unknown[] = [];
    const tuples: string[] = [];
    fixes.forEach((fix, i) => {
      const b = i * COLUMNS_PER_ROW;
      // geog is built from the two coordinate params with ST_MakePoint(lng, lat).
      tuples.push(
        `($${b + 1}, $${b + 2}, ST_SetSRID(ST_MakePoint($${b + 3}, $${b + 4}), 4326)::geography,` +
          ` $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12}, $${b + 13})`,
      );
      values.push(
        fix.userId,
        fix.uuid,
        fix.coords.longitude,
        fix.coords.latitude,
        fix.accuracy,
        fix.speed,
        fix.heading,
        fix.battery,
        fix.isMoving,
        fix.event,
        fix.geofenceId,
        fix.geofenceAction,
        fix.recordedAt,
      );
    });

    await this.pool.query(
      `INSERT INTO location_history
         (user_id, uuid, geog, accuracy, speed, heading, battery, is_moving, event, geofence_id, geofence_action, recorded_at)
       VALUES ${tuples.join(', ')}
       ON CONFLICT (uuid) DO NOTHING`,
      values,
    );
  }
}
