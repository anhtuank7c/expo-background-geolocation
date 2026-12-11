// Wire types mirrored from the server's domain. Kept small and explicit rather
// than shared through a package, so the example stays a two-folder read.

export type Role = 'driver' | 'customer';

export type OrderStatus =
  | 'pending'
  | 'assigned'
  | 'picked_up'
  | 'en_route'
  | 'delivered'
  | 'cancelled';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface Order {
  id: string;
  customerId: string;
  driverId: string | null;
  status: OrderStatus;
  restaurant: LatLng;
  dropoff: LatLng;
  createdAt: string;
  updatedAt: string;
}

export interface TrackingSnapshot {
  orderId: string;
  driverId: string;
  coords: LatLng;
  heading: number | null;
  speed: number | null;
  isMoving: boolean;
  remainingMetres: number;
  etaSeconds: number;
  recordedAt: string;
}

export interface AuthResponse<P> {
  token: string;
  profile: P;
}

export interface DriverProfile {
  id: string;
  name: string;
  vehicle: string;
  status: string;
}

export interface CustomerProfile {
  id: string;
  name: string;
}

export interface OrderTracking {
  order: Order;
  snapshot: TrackingSnapshot | null;
}

export interface AvailableOrders {
  orders: Order[];
}

export interface ActiveOrder {
  order: Order | null;
}
