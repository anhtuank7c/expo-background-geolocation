import { haversineMetres } from '../../domain/coordinates';
import type { Order, TrackingSnapshot } from '../../domain/entities';
import { NotFoundError } from '../../domain/errors';
import type { LocationRepository, OrderRepository } from '../../domain/ports';
import type { EtaEstimator } from '../eta';

export interface OrderTracking {
  readonly order: Order;
  /** Null until the first location fix has been received for this driver. */
  readonly snapshot: TrackingSnapshot | null;
}

/**
 * The REST read model behind the customer's tracking screen: the order plus the
 * latest derived tracking snapshot. The realtime channel pushes subsequent
 * updates; this is the initial load / reconnect fetch.
 */
export class GetOrderTracking {
  constructor(
    private readonly orders: OrderRepository,
    private readonly locations: LocationRepository,
    private readonly eta: EtaEstimator,
  ) {}

  async execute(orderId: string): Promise<OrderTracking> {
    const order = await this.orders.findById(orderId);
    if (!order) throw new NotFoundError('order', orderId);
    if (!order.driverId) return { order, snapshot: null };

    const fix = await this.locations.latestForDriver(order.driverId);
    if (!fix) return { order, snapshot: null };

    const remainingMetres = Math.round(haversineMetres(fix.coords, order.dropoff));
    const snapshot: TrackingSnapshot = {
      orderId: order.id,
      driverId: order.driverId,
      coords: fix.coords,
      heading: fix.heading,
      speed: fix.speed,
      isMoving: fix.isMoving,
      remainingMetres,
      etaSeconds: this.eta.estimateSeconds(remainingMetres, fix.speed),
      recordedAt: fix.recordedAt,
    };
    return { order, snapshot };
  }
}
