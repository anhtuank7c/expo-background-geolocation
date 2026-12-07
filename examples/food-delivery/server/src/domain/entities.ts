import type { LatLng } from './coordinates';

export type Role = 'driver' | 'customer';

export type DriverStatus = 'offline' | 'available' | 'on_trip';

/**
 * Order lifecycle. The driver app starts/stops background tracking off these
 * transitions (tracking runs while `assigned` → `en_route`, stops at a terminal
 * state), so the set is deliberately small and linear.
 */
export type OrderStatus =
  | 'pending' // created, no driver yet
  | 'assigned' // driver assigned, heading to the restaurant
  | 'picked_up' // food collected, heading to the customer
  | 'en_route' // alias kept distinct for UI; same tracking behaviour as picked_up
  | 'delivered'
  | 'cancelled';

export const ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  'assigned',
  'picked_up',
  'en_route',
];

export function isActiveOrderStatus(status: OrderStatus): boolean {
  return ACTIVE_ORDER_STATUSES.includes(status);
}

export interface Driver {
  readonly id: string;
  readonly name: string;
  readonly vehicle: string;
  readonly status: DriverStatus;
}

export interface Customer {
  readonly id: string;
  readonly name: string;
}

export interface Order {
  readonly id: string;
  readonly customerId: string;
  readonly driverId: string | null;
  readonly status: OrderStatus;
  readonly restaurant: LatLng;
  readonly dropoff: LatLng;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/**
 * One driver location sample. Mirrors the subset of the
 * expo-background-geolocation `Location` payload the server cares about; the
 * HTTP DTO maps the library's wire shape onto this.
 */
export interface LocationFix {
  readonly driverId: string;
  readonly orderId: string | null;
  /** The library's per-fix id. Deduped on at persistence so retries are idempotent. */
  readonly uuid: string | null;
  readonly coords: LatLng;
  readonly accuracy: number | null;
  readonly speed: number | null;
  readonly heading: number | null;
  readonly odometer: number | null;
  readonly isMoving: boolean;
  readonly activityType: string | null;
  readonly batteryLevel: number | null;
  /** `motionchange` | `activitychange` | `geofence` | null for an ordinary fix. */
  readonly event: string | null;
  readonly recordedAt: Date;
}

/**
 * What a subscribed customer receives for live tracking. Derived from the most
 * recent fix plus the order's dropoff; broadcast over the realtime channel.
 */
export interface TrackingSnapshot {
  readonly orderId: string;
  readonly driverId: string;
  readonly coords: LatLng;
  readonly heading: number | null;
  readonly speed: number | null;
  readonly isMoving: boolean;
  readonly remainingMetres: number;
  readonly etaSeconds: number;
  readonly recordedAt: Date;
}
