import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { Role } from '../types';

export interface AuthState {
  role: Role | null;
  token: string | null;
  userId: string | null;
  name: string | null;
}

const initialState: AuthState = { role: null, token: null, userId: null, name: null };

/**
 * The authenticated session. The driver's `token` is what gets handed to
 * expo-background-geolocation as `authorization.accessToken`, so the tracking
 * uploads carry the same bearer the REST calls do.
 */
const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedIn(
      state,
      action: PayloadAction<{ role: Role; token: string; userId: string; name: string }>,
    ) {
      return { ...action.payload };
    },
    signedOut() {
      return initialState;
    },
  },
});

export const { signedIn, signedOut } = authSlice.actions;
export default authSlice.reducer;
