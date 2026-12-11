import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { LatLng, TrackingSnapshot } from '../types';

export interface TrackingState {
  /** Latest snapshot per order id. The socket middleware writes here. */
  byOrder: Record<string, TrackingSnapshot>;
  /** The driver's travelled path per order, accumulated from each snapshot. */
  trailByOrder: Record<string, LatLng[]>;
  connected: boolean;
}

const initialState: TrackingState = { byOrder: {}, trailByOrder: {}, connected: false };

/** Drop a near-duplicate point so a stationary driver doesn't bloat the trail. */
function sameSpot(a: LatLng, b: LatLng): boolean {
  return Math.abs(a.latitude - b.latitude) < 1e-5 && Math.abs(a.longitude - b.longitude) < 1e-5;
}

const MAX_TRAIL = 1000;

/**
 * Live tracking, kept normalised by order id so a snapshot update only
 * re-renders components selecting that order — the map subscribes to one order
 * and is isolated from unrelated socket traffic. Alongside the latest snapshot
 * we keep the growing trail of where the driver has been, which the map draws as
 * the delivery route.
 */
const trackingSlice = createSlice({
  name: 'tracking',
  initialState,
  reducers: {
    snapshotReceived(state, action: PayloadAction<TrackingSnapshot>) {
      const snap = action.payload;
      state.byOrder[snap.orderId] = snap;
      const trail = state.trailByOrder[snap.orderId] ?? [];
      const last = trail[trail.length - 1];
      if (!last || !sameSpot(last, snap.coords)) {
        trail.push(snap.coords);
        if (trail.length > MAX_TRAIL) trail.shift();
      }
      state.trailByOrder[snap.orderId] = trail;
    },
    connectionChanged(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
    trackingCleared(state, action: PayloadAction<string>) {
      delete state.byOrder[action.payload];
      delete state.trailByOrder[action.payload];
    },
  },
});

export const { snapshotReceived, connectionChanged, trackingCleared } = trackingSlice.actions;
export default trackingSlice.reducer;
