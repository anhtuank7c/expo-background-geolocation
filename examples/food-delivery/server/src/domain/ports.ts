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
  /** Hydrate several drivers by id. Order is not guaranteed; callers re-sort. */
  findManyByIds(ids: string[]): Promise<Driver[]>;
  upsert(driver: Driver): Promise<void>;
  setStatus(id: string, status: DriverStatus): Promise<void>;
}

/** A driver id with its distance from the query point. */
export interface NearbyDriver {
  readonly driverId: string;
  readonly distanceMetres: number;
}

/**
 * Where each driver is *now*. Separated from the append-only history because it
 * is the real write-hot state: updated on every batch and read for dispatch.
 * The Postgres adapter keeps it in a column; the Redis adapter uses GEO, which
 * takes that churn off the primary and out of a spatial index on the hot path.
 */
export interface CurrentLocationStore {
  record(driverId: string, point: LatLng, at: Date): Promise<void>;
  /** Nearest drivers with a known position within the radius, closest first. */
  nearest(point: LatLng, radiusMetres: number, limit: number): Promise<NearbyDriver[]>;
}

/**
 * The latest tracking snapshot per order, replayed to a client the moment it
 * subscribes. Shared (Redis) so a late joiner landing on any instance sees the
 * last position, not a blank map.
 */
export interface SnapshotCache {
  set(snapshot: TrackingSnapshot): Promise<void>;
  get(orderId: string): Promise<TrackingSnapshot | null>;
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
  /** Pending (unassigned) orders a driver can accept, newest first. */
  findPending(limit: number): Promise<Order[]>;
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
