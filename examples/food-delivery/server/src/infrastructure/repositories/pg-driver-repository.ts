import type { Pool, PoolClient } from 'pg';
import type { LatLng } from '../../domain/coordinates';
import type { Driver, DriverStatus } from '../../domain/entities';
import type { DriverRepository } from '../../domain/ports';

interface DriverRow {
  id: string;
  name: string;
  vehicle: string;
  status: DriverStatus;
}

function toDriver(row: DriverRow): Driver {
  return { id: row.id, name: row.name, vehicle: row.vehicle, status: row.status };
}

export class PgDriverRepository implements DriverRepository {
  constructor(private readonly db: Pool | PoolClient) {}

  async findById(id: string): Promise<Driver | null> {
    const { rows } = await this.db.query<DriverRow>(
      'SELECT id, name, vehicle, status FROM drivers WHERE id = $1',
      [id],
    );
    return rows[0] ? toDriver(rows[0]) : null;
  }

  async upsert(driver: Driver): Promise<void> {
    await this.db.query(
      `INSERT INTO drivers (id, name, vehicle, status)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, vehicle = EXCLUDED.vehicle, status = EXCLUDED.status`,
      [driver.id, driver.name, driver.vehicle, driver.status],
    );
  }

  async setStatus(id: string, status: DriverStatus): Promise<void> {
    await this.db.query('UPDATE drivers SET status = $2 WHERE id = $1', [id, status]);
  }

  async nearestAvailable(point: LatLng, radiusMetres: number, limit: number): Promise<Driver[]> {
    const { rows } = await this.db.query<DriverRow>(
      `SELECT id, name, vehicle, status
         FROM drivers
        WHERE status = 'available'
          AND last_location IS NOT NULL
          AND ST_DWithin(last_location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
        ORDER BY last_location <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
        LIMIT $4`,
      [point.longitude, point.latitude, radiusMetres, limit],
    );
    return rows.map(toDriver);
  }
}
