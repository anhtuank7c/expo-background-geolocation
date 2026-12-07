import { createAction, type Middleware } from '@reduxjs/toolkit';
import { io, type Socket } from 'socket.io-client';
import { API_URL } from '../config';
import type { TrackingSnapshot } from '../types';
import { connectionChanged, snapshotReceived } from './trackingSlice';

// Command actions the middleware reacts to (dispatched from components).
export const socketConnect = createAction<{ token: string }>('socket/connect');
export const socketSubscribe = createAction<{ orderId: string }>('socket/subscribe');
export const socketUnsubscribe = createAction<{ orderId: string }>('socket/unsubscribe');
export const socketDisconnect = createAction('socket/disconnect');

/**
 * Bridges the Socket.IO live-tracking channel to the store. A single long-lived
 * socket is owned here (never in a component, so it survives re-renders and
 * screen changes); incoming `tracking:update` events are dispatched into the
 * tracking slice. Keeping the socket out of React also means no effect-cleanup
 * races tearing the connection down and back up.
 */
export const socketMiddleware: Middleware = (store) => {
  let socket: Socket | null = null;

  const teardown = (): void => {
    socket?.disconnect();
    socket = null;
    store.dispatch(connectionChanged(false));
  };

  return (next) => (action) => {
    if (socketConnect.match(action)) {
      teardown();
      socket = io(API_URL, { auth: { token: action.payload.token }, transports: ['websocket'] });
      socket.on('connect', () => store.dispatch(connectionChanged(true)));
      socket.on('disconnect', () => store.dispatch(connectionChanged(false)));
      socket.on('tracking:update', (snapshot: TrackingSnapshot) => {
        store.dispatch(snapshotReceived(snapshot));
      });
    } else if (socketSubscribe.match(action)) {
      socket?.emit('subscribe', { orderId: action.payload.orderId });
    } else if (socketUnsubscribe.match(action)) {
      socket?.emit('unsubscribe', { orderId: action.payload.orderId });
    } else if (socketDisconnect.match(action)) {
      teardown();
    }
    return next(action);
  };
};
