import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { API_URL } from '../config';
import type {
  ActiveOrder,
  AuthResponse,
  AvailableOrders,
  CustomerProfile,
  DriverProfile,
  LatLng,
  Order,
  OrderStatus,
  OrderTracking,
} from '../types';
import type { RootState } from './index';

/**
 * Server cache via RTK Query: request dedup, caching, and tag-based
 * invalidation handled for us. The bearer token is read from auth state on every
 * request, so components never thread it through by hand.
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
  tagTypes: ['Order', 'Available', 'ActiveOrder'],
  endpoints: (build) => ({
    authDriver: build.mutation<AuthResponse<DriverProfile>, { name: string; vehicle: string }>({
      query: (body) => ({ url: '/auth/driver', method: 'POST', body }),
    }),
    authCustomer: build.mutation<AuthResponse<CustomerProfile>, { name: string }>({
      query: (body) => ({ url: '/auth/customer', method: 'POST', body }),
    }),
    createOrder: build.mutation<Order, { restaurant: LatLng; dropoff: LatLng }>({
      query: (body) => ({ url: '/orders', method: 'POST', body }),
      invalidatesTags: (order) => (order ? [{ type: 'Order', id: order.id }] : []),
    }),
    assignDriver: build.mutation<Order, { orderId: string; driverId: string }>({
      query: ({ orderId, driverId }) => ({
        url: `/orders/${orderId}/assign`,
        method: 'POST',
        body: { driverId },
      }),
      invalidatesTags: (_r, _e, { orderId }) => [{ type: 'Order', id: orderId }],
    }),
    // Driver dispatch feed: pending orders waiting to be accepted.
    availableOrders: build.query<AvailableOrders, void>({
      query: () => '/orders/available',
      providesTags: ['Available'],
    }),
    // The driver's own active order (recover after reload / cold start).
    activeOrder: build.query<ActiveOrder, void>({
      query: () => '/orders/active',
      providesTags: ['ActiveOrder'],
    }),
    // A driver accepts a pending order (self-assign from the token).
    acceptOrder: build.mutation<Order, string>({
      query: (orderId) => ({ url: `/orders/${orderId}/accept`, method: 'POST' }),
      invalidatesTags: (order) => [
        'Available',
        'ActiveOrder',
        ...(order ? [{ type: 'Order' as const, id: order.id }] : []),
      ],
    }),
    updateStatus: build.mutation<Order, { orderId: string; status: OrderStatus }>({
      query: ({ orderId, status }) => ({
        url: `/orders/${orderId}/status`,
        method: 'PATCH',
        body: { status },
      }),
      invalidatesTags: (_r, _e, { orderId }) => [
        { type: 'Order', id: orderId },
        'ActiveOrder',
      ],
    }),
    getOrderTracking: build.query<OrderTracking, string>({
      query: (orderId) => `/orders/${orderId}`,
      providesTags: (_r, _e, orderId) => [{ type: 'Order', id: orderId }],
    }),
  }),
});

export const {
  useAuthDriverMutation,
  useAuthCustomerMutation,
  useCreateOrderMutation,
  useAssignDriverMutation,
  useUpdateStatusMutation,
  useGetOrderTrackingQuery,
  useAvailableOrdersQuery,
  useActiveOrderQuery,
  useAcceptOrderMutation,
} = api;
