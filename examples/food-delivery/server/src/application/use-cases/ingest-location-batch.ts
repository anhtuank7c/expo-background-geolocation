import { haversineMetres } from '../../domain/coordinates';
import type { LocationFix, Order, TrackingSnapshot } from '../../domain/entities';
import type {
  CurrentLocationStore,
  LocationRepository,
  OrderRepository,
  TrackingBroadcaster,
} from '../../domain/ports';
import type { EtaEstimator } from '../eta';

export interface IngestResult {
  readonly accepted: number;
  readonly orderId: string | null;
  readonly broadcast: boolean;
}

/**
 * The core write path: a driver's app uploads a batch of location fixes
 * (expo-background-geolocation `batchSync`), the server persists them, and — if
 * the driver is on an active order — derives the latest tracking snapshot and
 * fans it out to the subscribed customer.
 *
 * Persistence happens for every fix regardless of whether anyone is watching
 * (the trip history is the source of truth); the broadcast is best-effort on top.
 */
export class IngestLocationBatch {
  constructor(
    private readonly orders: OrderRepository,
    private readonly locations: LocationRepository,
    private readonly currentLocation: CurrentLocationStore,
    private readonly broadcaster: TrackingBroadcaster,
    private readonly eta: EtaEstimator,
  ) {}

  async execute(driverId: string, fixes: readonly LocationFix[]): Promise<IngestResult> {
    if (fixes.length === 0) {
      return { accepted: 0, orderId: null, broadcast: false };
    }

    const activeOrder = await this.orders.findActiveByDriver(driverId);
    const orderId = activeOrder?.id ?? null;

    // Stamp each fix with the driver and the resolved order, then append to
    // history (idempotent on uuid, so a retried batch is a no-op).
    const stamped: LocationFix[] = fixes.map((fix) => ({ ...fix, driverId, orderId }));
    await this.locations.insertBatch(stamped);

    // Update "where is this driver now" from the newest fix — the dispatch read
    // model — whether or not they are on an order.
    const newest = stamped.reduce((a, b) => (b.recordedAt > a.recordedAt ? b : a));
    await this.currentLocation.record(driverId, newest.coords, newest.recordedAt);

    if (!activeOrder) {
      return { accepted: stamped.length, orderId: null, broadcast: false };
    }

    this.broadcaster.publish(this.toSnapshot(activeOrder, newest));
    return { accepted: stamped.length, orderId, broadcast: true };
  }

  private toSnapshot(order: Order, fix: LocationFix): TrackingSnapshot {
    const remainingMetres = Math.round(haversineMetres(fix.coords, order.dropoff));
    return {
      orderId: order.id,
      driverId: fix.driverId,
      coords: fix.coords,
      heading: fix.heading,
      speed: fix.speed,
      isMoving: fix.isMoving,
      remainingMetres,
      etaSeconds: this.eta.estimateSeconds(remainingMetres, fix.speed),
      recordedAt: fix.recordedAt,
    };
  }
}
