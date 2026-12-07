import type { Pool } from 'pg';
import { latLng } from '../../domain/coordinates';
import type { Place } from '../../domain/entities';
import type { PlaceRepository } from '../../domain/ports';

interface PlaceRow {
  id: string;
  user_id: string;
  name: string;
  lat: number;
  lng: number;
  radius_metres: number;
}

const COLUMNS = `
  id, user_id, name,
  ST_Y(center::geometry) AS lat, ST_X(center::geometry) AS lng,
  radius_metres
`;

const toPlace = (r: PlaceRow): Place => ({
  id: r.id,
  userId: r.user_id,
  name: r.name,
  center: latLng(r.lat, r.lng),
  radiusMetres: r.radius_metres,
});

export class PgPlaceRepository implements PlaceRepository {
  constructor(private readonly pool: Pool) {}

  async create(place: Place): Promise<void> {
    await this.pool.query(
      `INSERT INTO places (id, user_id, name, center, radius_metres)
       VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography, $6)`,
      [
        place.id,
        place.userId,
        place.name,
        place.center.longitude,
        place.center.latitude,
        place.radiusMetres,
      ],
    );
  }

  async listByUser(userId: string): Promise<Place[]> {
    const { rows } = await this.pool.query<PlaceRow>(
      `SELECT ${COLUMNS} FROM places WHERE user_id = $1 ORDER BY name`,
      [userId],
    );
    return rows.map(toPlace);
  }

  async findById(id: string): Promise<Place | null> {
    const { rows } = await this.pool.query<PlaceRow>(
      `SELECT ${COLUMNS} FROM places WHERE id = $1`,
      [id],
    );
    return rows[0] ? toPlace(rows[0]) : null;
  }

  async delete(id: string, userId: string): Promise<void> {
    await this.pool.query('DELETE FROM places WHERE id = $1 AND user_id = $2', [id, userId]);
  }
}
