import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { API_URL } from '../config';
import type {
  AuthResponse,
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
  tagTypes: ['Order'],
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
    updateStatus: build.mutation<Order, { orderId: string; status: OrderStatus }>({
      query: ({ orderId, status }) => ({
        url: `/orders/${orderId}/status`,
        method: 'PATCH',
        body: { status },
      }),
      invalidatesTags: (_r, _e, { orderId }) => [{ type: 'Order', id: orderId }],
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
} = api;
