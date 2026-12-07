import type { Pool } from 'pg';
import { latLng } from '../../domain/coordinates';
import type { Presence, SharingMode } from '../../domain/entities';
import type { NearbyUser, PresenceStore } from '../../domain/ports';

interface PresenceRow {
  user_id: string;
  lat: number | null;
  lng: number | null;
  battery: number | null;
  is_moving: boolean;
  sharing: SharingMode;
  last_seen_at: Date;
}

const SELECT = `
  user_id,
  ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
  battery, is_moving, sharing, last_seen_at
`;

const toPresence = (r: PresenceRow): Presence => ({
  userId: r.user_id,
  coords: r.lat !== null && r.lng !== null ? latLng(r.lat, r.lng) : null,
  battery: r.battery,
  isMoving: r.is_moving,
  sharing: r.sharing,
  lastSeenAt: r.last_seen_at,
});

/**
 * Presence as a single upserted row per user, with the position in a GiST-indexed
 * geography column so "friends near me" is a KNN query. The last-seen guard keeps
 * an out-of-order batch from moving a friend backwards in time.
 */
export class PgPresenceStore implements PresenceStore {
  constructor(private readonly pool: Pool) {}

  async record(p: Presence): Promise<void> {
    const lng = p.coords?.longitude ?? null;
    const lat = p.coords?.latitude ?? null;
    await this.pool.query(
      `INSERT INTO user_presence (user_id, location, battery, is_moving, sharing, last_seen_at)
       VALUES (
         $1,
         CASE WHEN $2::double precision IS NULL THEN NULL
              ELSE ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography END,
         $4, $5, $6, $7
       )
       ON CONFLICT (user_id) DO UPDATE SET
         location = EXCLUDED.location,
         battery = EXCLUDED.battery,
         is_moving = EXCLUDED.is_moving,
         sharing = EXCLUDED.sharing,
         last_seen_at = EXCLUDED.last_seen_at
       WHERE user_presence.last_seen_at <= EXCLUDED.last_seen_at`,
      [p.userId, lng, lat, p.battery, p.isMoving, p.sharing, p.lastSeenAt],
    );
  }

  async get(userId: string): Promise<Presence | null> {
    const { rows } = await this.pool.query<PresenceRow>(
      `SELECT ${SELECT} FROM user_presence WHERE user_id = $1`,
      [userId],
    );
    return rows[0] ? toPresence(rows[0]) : null;
  }

  async getMany(userIds: string[]): Promise<Presence[]> {
    if (userIds.length === 0) return [];
    const { rows } = await this.pool.query<PresenceRow>(
      `SELECT ${SELECT} FROM user_presence WHERE user_id = ANY($1)`,
      [userIds],
    );
    return rows.map(toPresence);
  }

  async nearby(
    userId: string,
    candidateIds: string[],
    radiusMetres: number,
  ): Promise<NearbyUser[]> {
    if (candidateIds.length === 0) return [];
    const { rows } = await this.pool.query<{ user_id: string; dist: number }>(
      `SELECT p.user_id, ST_Distance(p.location, me.location) AS dist
         FROM user_presence p, user_presence me
        WHERE me.user_id = $1 AND me.location IS NOT NULL
          AND p.user_id = ANY($2) AND p.location IS NOT NULL
          AND p.sharing = 'live'
          AND ST_DWithin(p.location, me.location, $3)
        ORDER BY me.location <-> p.location`,
      [userId, candidateIds, radiusMetres],
    );
    return rows.map((r) => ({ userId: r.user_id, distanceMetres: r.dist }));
  }
}
