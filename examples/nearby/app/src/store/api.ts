import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { API_URL } from '../config';
import type {
  AuthResponse,
  FriendWithPresence,
  IncomingRequest,
  NearbyFriend,
  Place,
  SharingMode,
} from '../types';
import type { RootState } from './index';

/**
 * Server cache via RTK Query: request dedup, caching and tag invalidation. The
 * bearer token is read from auth state on every request, so components never
 * thread it through by hand.
 */
export const api = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({
    baseUrl: `${API_URL}/api/v1`,
    prepareHeaders: (headers, { getState }) => {
      const token = (getState() as RootState).auth.token;
      if (token) headers.set('authorization', `Bearer ${token}`);
      return headers;
    },
  }),
  tagTypes: ['Friends', 'Requests', 'Places'],
  endpoints: (build) => ({
    login: build.mutation<AuthResponse, { handle: string; name: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
    }),
    getFriends: build.query<{ friends: FriendWithPresence[] }, void>({
      query: () => '/friends',
      providesTags: ['Friends'],
    }),
    getRequests: build.query<{ requests: IncomingRequest[] }, void>({
      query: () => '/friends/requests',
      providesTags: ['Requests'],
    }),
    sendRequest: build.mutation<{ ok: boolean }, { handle: string }>({
      query: (body) => ({ url: '/friends/requests', method: 'POST', body }),
    }),
    acceptRequest: build.mutation<unknown, { id: string }>({
      query: ({ id }) => ({ url: `/friends/requests/${id}/accept`, method: 'POST' }),
      invalidatesTags: ['Friends', 'Requests'],
    }),
    getNearby: build.query<{ nearby: NearbyFriend[]; radiusMetres: number }, void>({
      query: () => '/friends/nearby',
    }),
    setSharing: build.mutation<{ sharing: SharingMode }, { mode: SharingMode }>({
      query: (body) => ({ url: '/me/sharing', method: 'PATCH', body }),
    }),
    getPlaces: build.query<{ places: Place[] }, void>({
      query: () => '/places',
      providesTags: ['Places'],
    }),
    createPlace: build.mutation<
      { place: Place },
      { name: string; latitude: number; longitude: number; radiusMetres: number }
    >({
      query: (body) => ({ url: '/places', method: 'POST', body }),
      invalidatesTags: ['Places'],
    }),
    deletePlace: build.mutation<void, { id: string }>({
      query: ({ id }) => ({ url: `/places/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Places'],
    }),
  }),
});

export const {
  useLoginMutation,
  useGetFriendsQuery,
  useGetRequestsQuery,
  useSendRequestMutation,
  useAcceptRequestMutation,
  useGetNearbyQuery,
  useSetSharingMutation,
  useGetPlacesQuery,
  useCreatePlaceMutation,
  useDeletePlaceMutation,
} = api;
