import type { Order, OrderStatus } from '../../domain/entities';
import { isActiveOrderStatus } from '../../domain/entities';
import { ConflictError, NotFoundError } from '../../domain/errors';
import type { Clock, DriverRepository, OrderRepository } from '../../domain/ports';

const ALLOWED: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['assigned', 'cancelled'],
  assigned: ['picked_up', 'cancelled'],
  picked_up: ['en_route', 'delivered', 'cancelled'],
  en_route: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

/**
 * Advance an order through its lifecycle. Reaching a terminal state releases the
 * driver back to `available` (their app stops background tracking off the same
 * transition).
 */
export class UpdateOrderStatus {
  constructor(
    private readonly orders: OrderRepository,
    private readonly drivers: DriverRepository,
    private readonly clock: Clock,
  ) {}

  async execute(orderId: string, next: OrderStatus): Promise<Order> {
    const order = await this.orders.findById(orderId);
    if (!order) throw new NotFoundError('order', orderId);

    if (!ALLOWED[order.status].includes(next)) {
      throw new ConflictError(`illegal transition ${order.status} → ${next}`);
    }

    const updated = await this.orders.updateStatus(orderId, next, this.clock.now());
    if (order.driverId && !isActiveOrderStatus(next)) {
      await this.drivers.setStatus(order.driverId, 'available');
    }
    return updated;
  }
}
