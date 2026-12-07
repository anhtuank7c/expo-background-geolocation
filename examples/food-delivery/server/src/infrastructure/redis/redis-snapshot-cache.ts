import type Redis from 'ioredis';
import type { TrackingSnapshot } from '../../domain/entities';
import type { SnapshotCache } from '../../domain/ports';

const TTL_SECONDS = 60 * 60 * 24; // a day; orders are short-lived

function keyFor(orderId: string): string {
  return `snapshot:${orderId}`;
}

/**
 * Shared latest-snapshot cache. Because it lives in Redis, a client subscribing
 * on any instance gets the last known position replayed — the single-node
 * in-memory map could only replay what its own process had seen.
 */
export class RedisSnapshotCache implements SnapshotCache {
  constructor(private readonly redis: Redis) {}

  async set(snapshot: TrackingSnapshot): Promise<void> {
    const wire = { ...snapshot, recordedAt: snapshot.recordedAt.toISOString() };
    await this.redis.set(keyFor(snapshot.orderId), JSON.stringify(wire), 'EX', TTL_SECONDS);
  }

  async get(orderId: string): Promise<TrackingSnapshot | null> {
    const raw = await this.redis.get(keyFor(orderId));
    if (!raw) return null;
    const wire = JSON.parse(raw) as Omit<TrackingSnapshot, 'recordedAt'> & { recordedAt: string };
    return { ...wire, recordedAt: new Date(wire.recordedAt) };
  }
}
