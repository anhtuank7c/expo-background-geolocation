import type { LatLng } from '../../domain/coordinates';
import type { Order } from '../../domain/entities';
import { NotFoundError } from '../../domain/errors';
import type { Clock, CustomerRepository, IdGenerator, OrderRepository } from '../../domain/ports';

export interface CreateOrderInput {
  readonly customerId: string;
  readonly restaurant: LatLng;
  readonly dropoff: LatLng;
}

/** A customer places an order. It starts `pending` until dispatch assigns a driver. */
export class CreateOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly customers: CustomerRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(input: CreateOrderInput): Promise<Order> {
    const customer = await this.customers.findById(input.customerId);
    if (!customer) throw new NotFoundError('customer', input.customerId);

    const now = this.clock.now();
    const order: Order = {
      id: this.ids.next(),
      customerId: input.customerId,
      driverId: null,
      status: 'pending',
      restaurant: input.restaurant,
      dropoff: input.dropoff,
      createdAt: now,
      updatedAt: now,
    };
    await this.orders.create(order);
    return order;
  }
}
