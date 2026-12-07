import type { LatLng } from './coordinates';
import type {
  Customer,
  Driver,
  DriverStatus,
  LocationFix,
  Order,
  OrderStatus,
  TrackingSnapshot,
} from './entities';

/**
 * Outbound ports. The application layer depends only on these interfaces;
 * concrete Postgres/Socket.IO/JWT adapters live in infrastructure and are wired
 * in the composition root. This keeps the domain and use cases free of I/O.
 */

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface DriverRepository {
  findById(id: string): Promise<Driver | null>;
  upsert(driver: Driver): Promise<void>;
  setStatus(id: string, status: DriverStatus): Promise<void>;
  /** Available drivers nearest to a point, closest first (PostGIS KNN). */
  nearestAvailable(point: LatLng, radiusMetres: number, limit: number): Promise<Driver[]>;
}

export interface CustomerRepository {
  findById(id: string): Promise<Customer | null>;
  upsert(customer: Customer): Promise<void>;
}

export interface OrderRepository {
  findById(id: string): Promise<Order | null>;
  create(order: Order): Promise<void>;
  assignDriver(orderId: string, driverId: string, at: Date): Promise<Order>;
  updateStatus(orderId: string, status: OrderStatus, at: Date): Promise<Order>;
  /** The driver's current active order, if any. */
  findActiveByDriver(driverId: string): Promise<Order | null>;
}

export interface LocationRepository {
  /** Persist a batch of fixes in one round trip. */
  insertBatch(fixes: LocationFix[]): Promise<void>;
  /** The latest fix recorded for a driver, if any. */
  latestForDriver(driverId: string): Promise<LocationFix | null>;
}

/**
 * Fan-out to subscribed customers. The Socket.IO adapter implements this; a use
 * case just hands it a snapshot and does not know about sockets or rooms.
 */
export interface TrackingBroadcaster {
  publish(snapshot: TrackingSnapshot): void;
}

export interface TokenService {
  issue(payload: TokenPayload): string;
  verify(token: string): TokenPayload;
}

export interface TokenPayload {
  readonly sub: string;
  readonly role: 'driver' | 'customer';
}
