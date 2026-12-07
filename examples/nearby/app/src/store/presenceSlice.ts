import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { PlaceEvent, PresenceUpdate } from '../types';

export interface PresenceState {
  /** Latest presence per friend id. The socket middleware writes here. */
  byUser: Record<string, PresenceUpdate>;
  /** Most-recent place events ("Alice arrived Home"), newest first, capped. */
  placeFeed: PlaceEvent[];
  connected: boolean;
}

const FEED_CAP = 20;

const initialState: PresenceState = { byUser: {}, placeFeed: [], connected: false };

/**
 * Live friend state, kept normalised by friend id so a single friend's update
 * only re-renders components selecting that friend (the map markers are
 * memoised per friend). A separate capped feed holds place events.
 */
const presenceSlice = createSlice({
  name: 'presence',
  initialState,
  reducers: {
    presenceReceived(state, action: PayloadAction<PresenceUpdate>) {
      state.byUser[action.payload.userId] = action.payload;
    },
    presenceSeeded(state, action: PayloadAction<PresenceUpdate[]>) {
      for (const p of action.payload) state.byUser[p.userId] = p;
    },
    placeEventReceived(state, action: PayloadAction<PlaceEvent>) {
      state.placeFeed.unshift(action.payload);
      if (state.placeFeed.length > FEED_CAP) state.placeFeed.length = FEED_CAP;
    },
    connectionChanged(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
    presenceCleared() {
      return initialState;
    },
  },
});

export const {
  presenceReceived,
  presenceSeeded,
  placeEventReceived,
  connectionChanged,
  presenceCleared,
} = presenceSlice.actions;
export default presenceSlice.reducer;
