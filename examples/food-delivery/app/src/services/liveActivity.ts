import { Platform } from 'react-native';

import * as LiveActivity from '../../modules/live-activity';
import * as LiveUpdate from '../../modules/live-update';
import type { OrderStatus, TrackingSnapshot } from '../types';

// Cross-platform "live tracking" surface: an iOS Live Activity (ActivityKit) or
// an Android 16 Live Update (promoted ProgressStyle notification). Same lifecycle
// — begin on an active delivery, refresh on each fix, end on delivery — dispatched
// to whichever backend the platform has. Both no-op when unsupported.

/** Driver-facing status labels shown on the Lock Screen / Dynamic Island / chip. */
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

const isIOS = Platform.OS === 'ios';

// One delivery is active at a time; hold its handle + the bits each backend needs.
let currentId: string | null = null;
let currentTitle = '';
// Longest remaining distance seen ≈ the full route, so we can derive % progress
// for the Android ProgressStyle bar (iOS uses the raw ETA countdown instead).
let routeMetres = 0;

function progressPercent(snapshot: TrackingSnapshot | null): number {
  if (!snapshot) return 0;
  routeMetres = Math.max(routeMetres, snapshot.remainingMetres);
  if (routeMetres <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((1 - snapshot.remainingMetres / routeMetres) * 100)));
}

export function isLiveTrackingSupported(): boolean {
  return isIOS ? LiveActivity.isSupported() : LiveUpdate.isSupported();
}

/** Start the live tracking UI for a delivery (no-op if one is already running). */
export function beginDeliveryActivity(
  orderId: string,
  status: OrderStatus,
  snapshot: TrackingSnapshot | null,
): void {
  if (currentId || !isLiveTrackingSupported()) return;
  currentTitle = `Delivery #${orderId.slice(0, 4)}`;
  routeMetres = snapshot?.remainingMetres ?? 0;
  const eta = snapshot?.etaSeconds ?? 0;
  const dist = distanceText(snapshot);
  const moving = snapshot?.isMoving ?? false;
  currentId = isIOS
    ? LiveActivity.start(currentTitle, STATUS_TEXT[status], eta, dist, moving)
    : LiveUpdate.start(currentTitle, STATUS_TEXT[status], eta, dist, moving, progressPercent(snapshot));
}

/** Push the latest status / ETA / distance (and progress, Android) to the UI. */
export function refreshDeliveryActivity(status: OrderStatus, snapshot: TrackingSnapshot | null): void {
  if (!currentId) return;
  const eta = snapshot?.etaSeconds ?? 0;
  const dist = distanceText(snapshot);
  const moving = snapshot?.isMoving ?? false;
  if (isIOS) {
    void LiveActivity.update(currentId, STATUS_TEXT[status], eta, dist, moving);
  } else {
    void LiveUpdate.update(currentId, currentTitle, STATUS_TEXT[status], eta, dist, moving, progressPercent(snapshot));
  }
}

/** End the running live tracking UI, if any. */
export function endDeliveryActivity(): void {
  if (!currentId) return;
  if (isIOS) {
    void LiveActivity.end(currentId);
  } else {
    void LiveUpdate.end(currentId);
  }
  currentId = null;
  currentTitle = '';
  routeMetres = 0;
}
