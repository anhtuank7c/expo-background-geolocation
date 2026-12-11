import type { Order } from '../../domain/entities';
import type { OrderRepository } from '../../domain/ports';

/**
 * The driver's current active order, if any. Lets the driver app recover the
 * order it is delivering after a reload or cold start (the order lives on the
 * server, not in app memory).
 */
export class GetDriverActiveOrder {
  constructor(private readonly orders: OrderRepository) {}

  execute(driverId: string): Promise<Order | null> {
    return this.orders.findActiveByDriver(driverId);
  }
}
