import type { Pool, PoolClient } from 'pg';
import { latLng } from '../../domain/coordinates';
import type { Order, OrderStatus } from '../../domain/entities';
import { ConflictError, NotFoundError } from '../../domain/errors';
import type { OrderRepository } from '../../domain/ports';

interface OrderRow {
  id: string;
  customer_id: string;
  driver_id: string | null;
  status: OrderStatus;
  restaurant_lat: number;
  restaurant_lng: number;
  dropoff_lat: number;
  dropoff_lng: number;
  created_at: Date;
  updated_at: Date;
}

// Shared projection so geography columns come back as plain lat/lng numbers.
const COLUMNS = `
  id, customer_id, driver_id, status,
  ST_Y(restaurant::geometry) AS restaurant_lat,
  ST_X(restaurant::geometry) AS restaurant_lng,
  ST_Y(dropoff::geometry)    AS dropoff_lat,
  ST_X(dropoff::geometry)    AS dropoff_lng,
  created_at, updated_at
`;

function toOrder(row: OrderRow): Order {
  return {
    id: row.id,
    customerId: row.customer_id,
    driverId: row.driver_id,
    status: row.status,
    restaurant: latLng(row.restaurant_lat, row.restaurant_lng),
    dropoff: latLng(row.dropoff_lat, row.dropoff_lng),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PgOrderRepository implements OrderRepository {
  constructor(private readonly db: Pool | PoolClient) {}

  async findById(id: string): Promise<Order | null> {
    const { rows } = await this.db.query<OrderRow>(
      `SELECT ${COLUMNS} FROM orders WHERE id = $1`,
      [id],
    );
    return rows[0] ? toOrder(rows[0]) : null;
  }

  async create(order: Order): Promise<void> {
    await this.db.query(
      `INSERT INTO orders (id, customer_id, driver_id, status, restaurant, dropoff, created_at, updated_at)
       VALUES ($1, $2, $3, $4,
               ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography,
               ST_SetSRID(ST_MakePoint($7, $8), 4326)::geography,
               $9, $10)`,
      [
        order.id,
        order.customerId,
        order.driverId,
        order.status,
        order.restaurant.longitude,
        order.restaurant.latitude,
        order.dropoff.longitude,
        order.dropoff.latitude,
        order.createdAt,
        order.updatedAt,
      ],
    );
  }

  async assignDriver(orderId: string, driverId: string, at: Date): Promise<Order> {
    try {
      const { rows } = await this.db.query<OrderRow>(
        `UPDATE orders SET driver_id = $2, status = 'assigned', updated_at = $3
          WHERE id = $1 RETURNING ${COLUMNS}`,
        [orderId, driverId, at],
      );
      if (!rows[0]) throw new NotFoundError('order', orderId);
      return toOrder(rows[0]);
    } catch (err) {
      // The partial unique index guards "one active order per driver".
      if (isUniqueViolation(err)) {
        throw new ConflictError(`driver ${driverId} already has an active order`);
      }
      throw err;
    }
  }

  async updateStatus(orderId: string, status: OrderStatus, at: Date): Promise<Order> {
    const { rows } = await this.db.query<OrderRow>(
      `UPDATE orders SET status = $2, updated_at = $3 WHERE id = $1 RETURNING ${COLUMNS}`,
      [orderId, status, at],
    );
    if (!rows[0]) throw new NotFoundError('order', orderId);
    return toOrder(rows[0]);
  }

  async findActiveByDriver(driverId: string): Promise<Order | null> {
    const { rows } = await this.db.query<OrderRow>(
      `SELECT ${COLUMNS} FROM orders
        WHERE driver_id = $1 AND status IN ('assigned', 'picked_up', 'en_route')
        ORDER BY updated_at DESC LIMIT 1`,
      [driverId],
    );
    return rows[0] ? toOrder(rows[0]) : null;
  }

  async findPending(limit: number): Promise<Order[]> {
    const { rows } = await this.db.query<OrderRow>(
      `SELECT ${COLUMNS} FROM orders
        WHERE status = 'pending'
        ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map(toOrder);
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === '23505';
}
