import * as LiveActivity from '../../modules/live-activity';
import type { OrderStatus, TrackingSnapshot } from '../types';

/** Driver-facing status labels shown on the Lock Screen / Dynamic Island. */
const STATUS_TEXT: Record<OrderStatus, string> = {
  pending: 'Pending',
  assigned: 'Heading to the restaurant',
  picked_up: 'Picked up — delivering',
  en_route: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

function distanceText(snapshot: TrackingSnapshot | null): string {
  if (!snapshot) return 'Starting…';
  const m = snapshot.remainingMetres;
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km away` : `${Math.round(m)} m away`;
}

// One delivery is active at a time; hold its id here so update/end can find it.
let currentId: string | null = null;

export function isLiveActivitySupported(): boolean {
  return LiveActivity.isSupported();
}

/** Start the Live Activity for a delivery (no-op if one is already running). */
export function beginDeliveryActivity(
  orderId: string,
  status: OrderStatus,
  snapshot: TrackingSnapshot | null,
): void {
  if (currentId || !LiveActivity.isSupported()) return;
  currentId = LiveActivity.start(
    `Delivery #${orderId.slice(0, 4)}`,
    STATUS_TEXT[status],
    snapshot?.etaSeconds ?? 0,
    distanceText(snapshot),
    snapshot?.isMoving ?? false,
  );
}

/** Push the latest status / ETA / distance to a running Live Activity. */
export function refreshDeliveryActivity(status: OrderStatus, snapshot: TrackingSnapshot | null): void {
  if (!currentId) return;
  void LiveActivity.update(
    currentId,
    STATUS_TEXT[status],
    snapshot?.etaSeconds ?? 0,
    distanceText(snapshot),
    snapshot?.isMoving ?? false,
  );
}

/** End the running Live Activity, if any. */
export function endDeliveryActivity(): void {
  if (!currentId) return;
  void LiveActivity.end(currentId);
  currentId = null;
}
