import { createAction, type Middleware } from '@reduxjs/toolkit';
import { io, type Socket } from 'socket.io-client';
import { API_URL } from '../config';
import type { PlaceEvent, PresenceUpdate } from '../types';
import { api } from './api';
import { connectionChanged, placeEventReceived, presenceReceived } from './presenceSlice';

// Command actions the middleware reacts to (dispatched from components).
export const socketConnect = createAction<{ token: string }>('socket/connect');
/** Ask the server to recompute which friends' rooms this socket is in. */
export const socketResync = createAction('socket/resync');
export const socketDisconnect = createAction('socket/disconnect');

/**
 * Bridges the realtime channel to the store. One long-lived socket is owned here
 * (never in a component, so it survives re-renders and screen changes). On
 * connect the server joins this socket to every accepted friend's room and
 * replays their presence; updates and place events are dispatched into the
 * presence slice. An incoming friend request invalidates the RTK Query cache so
 * the requests list refetches.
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
      socket.on('presence:update', (p: PresenceUpdate) => store.dispatch(presenceReceived(p)));
      socket.on('place:event', (e: PlaceEvent) => store.dispatch(placeEventReceived(e)));
      socket.on('friend:request', () => {
        store.dispatch(api.util.invalidateTags(['Requests']));
      });
    } else if (socketResync.match(action)) {
      socket?.emit('resync');
    } else if (socketDisconnect.match(action)) {
      teardown();
    }
    return next(action);
  };
};
