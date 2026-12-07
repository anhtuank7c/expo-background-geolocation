import type { Pool, PoolClient } from 'pg';
import { latLng } from '../../domain/coordinates';
import type { LocationFix } from '../../domain/entities';
import type { LocationRepository } from '../../domain/ports';

interface FixRow {
  driver_id: string;
  order_id: string | null;
  lat: number;
  lng: number;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  odometer: number | null;
  is_moving: boolean;
  activity_type: string | null;
  battery_level: number | null;
  event: string | null;
  recorded_at: Date;
}

const SELECT_COLUMNS = `
  driver_id, order_id,
  ST_Y(geog::geometry) AS lat, ST_X(geog::geometry) AS lng,
  accuracy, speed, heading, odometer, is_moving, activity_type, battery_level, event, recorded_at
`;

const INSERT_COLUMNS = [
  'driver_id',
  'order_id',
  'accuracy',
  'speed',
  'heading',
  'odometer',
  'is_moving',
  'activity_type',
  'battery_level',
  'event',
  'recorded_at',
] as const;

function toFix(row: FixRow): LocationFix {
  return {
    driverId: row.driver_id,
    orderId: row.order_id,
    coords: latLng(row.lat, row.lng),
    accuracy: row.accuracy,
    speed: row.speed,
    heading: row.heading,
    odometer: row.odometer,
    isMoving: row.is_moving,
    activityType: row.activity_type,
    batteryLevel: row.battery_level,
    event: row.event,
    recordedAt: row.recorded_at,
  };
}

export class PgLocationRepository implements LocationRepository {
  constructor(private readonly pool: Pool) {}

  async insertBatch(fixes: LocationFix[]): Promise<void> {
    if (fixes.length === 0) return;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await this.insertRows(client, fixes);
      await this.refreshDriverLocations(client, fixes);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async latestForDriver(driverId: string): Promise<LocationFix | null> {
    const { rows } = await this.pool.query<FixRow>(
      `SELECT ${SELECT_COLUMNS} FROM location_fixes
        WHERE driver_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
      [driverId],
    );
    return rows[0] ? toFix(rows[0]) : null;
  }

  /** One multi-row INSERT. Each fix contributes a `geog` built from lng/lat plus its scalar columns. */
  private async insertRows(client: PoolClient, fixes: LocationFix[]): Promise<void> {
    const params: unknown[] = [];
    const tuples = fixes.map((fix) => {
      const base = params.length;
      // geog first (2 params), then the scalar columns in INSERT_COLUMNS order.
      params.push(
        fix.coords.longitude,
        fix.coords.latitude,
        fix.driverId,
        fix.orderId,
        fix.accuracy,
        fix.speed,
        fix.heading,
        fix.odometer,
        fix.isMoving,
        fix.activityType,
        fix.batteryLevel,
        fix.event,
        fix.recordedAt,
      );
      const geog = `ST_SetSRID(ST_MakePoint($${base + 1}, $${base + 2}), 4326)::geography`;
      const scalars = INSERT_COLUMNS.map((_, i) => `$${base + 3 + i}`).join(', ');
      return `(${geog}, ${scalars})`;
    });

    await client.query(
      `INSERT INTO location_fixes (geog, ${INSERT_COLUMNS.join(', ')}) VALUES ${tuples.join(', ')}`,
      params,
    );
  }

  /**
   * Keep each driver's denormalised last known position current, so the
   * dispatch KNN query reads one indexed column instead of scanning fixes.
   */
  private async refreshDriverLocations(client: PoolClient, fixes: LocationFix[]): Promise<void> {
    const newestByDriver = new Map<string, LocationFix>();
    for (const fix of fixes) {
      const current = newestByDriver.get(fix.driverId);
      if (!current || fix.recordedAt > current.recordedAt) newestByDriver.set(fix.driverId, fix);
    }

    for (const fix of newestByDriver.values()) {
      await client.query(
        `UPDATE drivers
            SET last_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
                last_seen_at = $4
          WHERE id = $1`,
        [fix.driverId, fix.coords.longitude, fix.coords.latitude, fix.recordedAt],
      );
    }
  }
}
