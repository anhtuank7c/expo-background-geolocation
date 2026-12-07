import type { TrackingSnapshot } from '../../domain/entities';
import type { SnapshotCache } from '../../domain/ports';

/** Single-node snapshot cache: a map in process memory. */
export class InMemorySnapshotCache implements SnapshotCache {
  private readonly byOrder = new Map<string, TrackingSnapshot>();

  async set(snapshot: TrackingSnapshot): Promise<void> {
    this.byOrder.set(snapshot.orderId, snapshot);
  }

  async get(orderId: string): Promise<TrackingSnapshot | null> {
    return this.byOrder.get(orderId) ?? null;
  }
}
