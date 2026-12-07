import type Redis from 'ioredis';
import type { LatLng } from '../../domain/coordinates';
import type { CurrentLocationStore, NearbyDriver } from '../../domain/ports';

const GEO_KEY = 'drivers:geo';

/**
 * Live driver positions in a Redis GEO set. GEOADD is O(log N) and in-memory, so
 * the per-batch position write never touches the primary database or a spatial
 * index on disk — the point of moving this hot state off Postgres. Dispatch is a
 * GEOSEARCH. (The append-only history still lands in Postgres.)
 */
export class RedisCurrentLocationStore implements CurrentLocationStore {
  constructor(private readonly redis: Redis) {}

  async record(driverId: string, point: LatLng, _at: Date): Promise<void> {
    await this.redis.geoadd(GEO_KEY, point.longitude, point.latitude, driverId);
  }

  async nearest(point: LatLng, radiusMetres: number, limit: number): Promise<NearbyDriver[]> {
    // [ [member, distance], ... ] ascending by distance.
    const raw = (await this.redis.geosearch(
      GEO_KEY,
      'FROMLONLAT',
      point.longitude,
      point.latitude,
      'BYRADIUS',
      radiusMetres,
      'm',
      'ASC',
      'COUNT',
      limit,
      'WITHDIST',
    )) as [string, string][];

    return raw.map(([driverId, distance]) => ({
      driverId,
      distanceMetres: Math.round(Number(distance)),
    }));
  }
}
