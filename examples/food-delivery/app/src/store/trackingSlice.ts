import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { TrackingSnapshot } from '../types';

export interface TrackingState {
  /** Latest snapshot per order id. The socket middleware writes here. */
  byOrder: Record<string, TrackingSnapshot>;
  connected: boolean;
}

const initialState: TrackingState = { byOrder: {}, connected: false };

/**
 * Live tracking, kept normalised by order id so a snapshot update only
 * re-renders components selecting that order — the map subscribes to one order
 * and is isolated from unrelated socket traffic.
 */
const trackingSlice = createSlice({
  name: 'tracking',
  initialState,
  reducers: {
    snapshotReceived(state, action: PayloadAction<TrackingSnapshot>) {
      state.byOrder[action.payload.orderId] = action.payload;
    },
    connectionChanged(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
    trackingCleared(state, action: PayloadAction<string>) {
      delete state.byOrder[action.payload];
    },
  },
});

export const { snapshotReceived, connectionChanged, trackingCleared } = trackingSlice.actions;
export default trackingSlice.reducer;
