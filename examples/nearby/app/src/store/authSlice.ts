import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { SharingMode, User } from '../types';

export interface AuthState {
  token: string | null;
  user: User | null;
}

const initialState: AuthState = { token: null, user: null };

/**
 * The signed-in session. `token` is handed to expo-background-geolocation as
 * `authorization.accessToken`, so the location uploads carry the same bearer as
 * the REST and socket layers.
 */
const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedIn(state, action: PayloadAction<{ token: string; user: User }>) {
      return { ...action.payload };
    },
    sharingChanged(state, action: PayloadAction<SharingMode>) {
      if (state.user) state.user.sharing = action.payload;
    },
    signedOut() {
      return initialState;
    },
  },
});

export const { signedIn, sharingChanged, signedOut } = authSlice.actions;
export default authSlice.reducer;
