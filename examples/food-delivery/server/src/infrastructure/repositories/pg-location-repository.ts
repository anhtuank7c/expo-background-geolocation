import type { Pool } from 'pg';
import { latLng } from '../../domain/coordinates';
import type { LocationFix } from '../../domain/entities';
import type { LocationRepository } from '../../domain/ports';

interface FixRow {
  driver_id: string;
  order_id: string | null;
  uuid: string | null;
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
  driver_id, order_id, uuid,
  ST_Y(geog::geometry) AS lat, ST_X(geog::geometry) AS lng,
  accuracy, speed, heading, odometer, is_moving, activity_type, battery_level, event, recorded_at
`;

const INSERT_COLUMNS = [
  'driver_id',
  'order_id',
  'uuid',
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
    uuid: row.uuid,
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

  /**
   * Append the batch to the history in one INSERT. Pure append: current-driver
   * position is a separate concern ({@link CurrentLocationStore}). Deduped on
   * uuid so a retried batch inserts nothing the second time.
   */
  async insertBatch(fixes: LocationFix[]): Promise<void> {
    if (fixes.length === 0) return;

    const params: unknown[] = [];
    const tuples = fixes.map((fix) => {
      const base = params.length;
      params.push(
        fix.coords.longitude,
        fix.coords.latitude,
        fix.driverId,
        fix.orderId,
        fix.uuid,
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

    await this.pool.query(
      `INSERT INTO location_fixes (geog, ${INSERT_COLUMNS.join(', ')})
       VALUES ${tuples.join(', ')}
       ON CONFLICT (uuid) DO NOTHING`,
      params,
    );
  }

  async latestForDriver(driverId: string): Promise<LocationFix | null> {
    const { rows } = await this.pool.query<FixRow>(
      `SELECT ${SELECT_COLUMNS} FROM location_fixes
        WHERE driver_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
      [driverId],
    );
    return rows[0] ? toFix(rows[0]) : null;
  }
}
