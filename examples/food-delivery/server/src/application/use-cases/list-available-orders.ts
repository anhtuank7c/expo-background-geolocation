import type { Order } from '../../domain/entities';
import type { OrderRepository } from '../../domain/ports';

/**
 * The driver-facing dispatch feed: pending orders no one has accepted yet.
 * A driver sees these and accepts one, which is the realistic alternative to a
 * customer hand-assigning a driver id.
 */
export class ListAvailableOrders {
  constructor(private readonly orders: OrderRepository) {}

  execute(limit = 20): Promise<Order[]> {
    return this.orders.findPending(limit);
  }
}
