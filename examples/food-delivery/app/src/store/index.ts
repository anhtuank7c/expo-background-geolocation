import { configureStore } from '@reduxjs/toolkit';
import { api } from './api';
import authReducer from './authSlice';
import { socketMiddleware } from './socketMiddleware';
import trackingReducer from './trackingSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    tracking: trackingReducer,
    [api.reducerPath]: api.reducer,
  },
  middleware: (getDefault) => getDefault().concat(api.middleware, socketMiddleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
