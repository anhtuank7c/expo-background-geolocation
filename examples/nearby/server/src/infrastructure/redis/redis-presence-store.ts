import type Redis from 'ioredis';
import { latLng } from '../../domain/coordinates';
import type { Presence, SharingMode } from '../../domain/entities';
import type { NearbyUser, PresenceStore } from '../../domain/ports';

const GEO_KEY = 'nearby:geo';
const key = (userId: string): string => `presence:${userId}`;
const TTL_SECONDS = 60 * 60 * 24 * 2;

/**
 * Presence kept off the primary: one Redis hash per user plus a GEO set for
 * proximity. Updating a moving friend touches Redis, not a GiST index on
 * Postgres, which is what lets this scale horizontally behind the Socket.IO
 * Redis adapter. Ghost users are removed from the GEO set so they never surface
 * in "nearby".
 */
export class RedisPresenceStore implements PresenceStore {
  constructor(private readonly redis: Redis) {}

  async record(p: Presence): Promise<void> {
    const hash: Record<string, string> = {
      userId: p.userId,
      battery: p.battery === null ? '' : String(p.battery),
      isMoving: p.isMoving ? '1' : '0',
      sharing: p.sharing,
      lastSeenAt: p.lastSeenAt.toISOString(),
      lat: p.coords ? String(p.coords.latitude) : '',
      lng: p.coords ? String(p.coords.longitude) : '',
    };
    const pipeline = this.redis.multi();
    pipeline.hset(key(p.userId), hash);
    pipeline.expire(key(p.userId), TTL_SECONDS);
    if (p.coords && p.sharing === 'live') {
      pipeline.geoadd(GEO_KEY, p.coords.longitude, p.coords.latitude, p.userId);
    } else {
      pipeline.zrem(GEO_KEY, p.userId);
    }
    await pipeline.exec();
  }

  async get(userId: string): Promise<Presence | null> {
    const hash = await this.redis.hgetall(key(userId));
    return hash && Object.keys(hash).length > 0 ? fromHash(hash) : null;
  }

  async getMany(userIds: string[]): Promise<Presence[]> {
    if (userIds.length === 0) return [];
    const pipeline = this.redis.multi();
    for (const id of userIds) pipeline.hgetall(key(id));
    const results = await pipeline.exec();
    const out: Presence[] = [];
    for (const entry of results ?? []) {
      const hash = entry?.[1] as Record<string, string> | undefined;
      if (hash && Object.keys(hash).length > 0) out.push(fromHash(hash));
    }
    return out;
  }

  async nearby(
    userId: string,
    candidateIds: string[],
    radiusMetres: number,
  ): Promise<NearbyUser[]> {
    if (candidateIds.length === 0) return [];
    const self = await this.redis.hgetall(key(userId));
    if (!self?.lat || !self?.lng) return []; // requester has no live position
    const allowed = new Set(candidateIds);

    // GEOSEARCH FROMLONLAT avoids requiring the requester to be a GEO member.
    const hits = (await this.redis.geosearch(
      GEO_KEY,
      'FROMLONLAT',
      self.lng,
      self.lat,
      'BYRADIUS',
      radiusMetres,
      'm',
      'ASC',
      'WITHDIST',
    )) as [string, string][];

    return hits
      .filter(([member]) => member !== userId && allowed.has(member))
      .map(([member, dist]) => ({ userId: member, distanceMetres: Number(dist) }));
  }
}

function fromHash(h: Record<string, string>): Presence {
  const hasCoords = h.lat !== '' && h.lng !== '' && h.lat !== undefined && h.lng !== undefined;
  return {
    userId: h.userId ?? '',
    coords: hasCoords ? latLng(Number(h.lat), Number(h.lng)) : null,
    battery: h.battery === '' || h.battery === undefined ? null : Number(h.battery),
    isMoving: h.isMoving === '1',
    sharing: (h.sharing as SharingMode) ?? 'live',
    lastSeenAt: new Date(h.lastSeenAt ?? Date.now()),
  };
}
