import type { Order } from '../../domain/entities';
import { ConflictError, NotFoundError } from '../../domain/errors';
import type { Clock, DriverRepository, OrderRepository } from '../../domain/ports';

/**
 * Dispatch assigns a driver to a pending order. On success the driver flips to
 * `on_trip` and the order to `assigned` — the transition the driver app watches
 * to start background tracking.
 */
export class AssignDriver {
  constructor(
    private readonly orders: OrderRepository,
    private readonly drivers: DriverRepository,
    private readonly clock: Clock,
  ) {}

  async execute(orderId: string, driverId: string): Promise<Order> {
    const order = await this.orders.findById(orderId);
    if (!order) throw new NotFoundError('order', orderId);
    if (order.status !== 'pending') {
      throw new ConflictError(`order ${orderId} is ${order.status}, cannot assign`);
    }

    const driver = await this.drivers.findById(driverId);
    if (!driver) throw new NotFoundError('driver', driverId);
    if (driver.status === 'on_trip') {
      throw new ConflictError(`driver ${driverId} is already on a trip`);
    }

    const assigned = await this.orders.assignDriver(orderId, driverId, this.clock.now());
    await this.drivers.setStatus(driverId, 'on_trip');
    return assigned;
  }
}
