import { z } from 'zod';
import { latLng } from '../../domain/coordinates';
import type { LocationFix } from '../../domain/entities';

const latLngSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
});

export const authDriverSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  vehicle: z.string().min(1),
});

export const authCustomerSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
});

export const createOrderSchema = z.object({
  restaurant: latLngSchema,
  dropoff: latLngSchema,
});

export const assignDriverSchema = z.object({
  driverId: z.string().min(1),
});

export const updateStatusSchema = z.object({
  status: z.enum(['assigned', 'picked_up', 'en_route', 'delivered', 'cancelled']),
});

export const nearbyQuerySchema = z.object({
  lat: z.coerce.number(),
  lng: z.coerce.number(),
  radius: z.coerce.number().positive().default(5000),
  limit: z.coerce.number().int().positive().max(50).default(10),
});

/**
 * One location as expo-background-geolocation serialises it on the wire. The
 * library is permissive about which fields are present (platform and config
 * dependent), so every field beyond the coordinate is optional and unknown keys
 * are ignored. `-1` sentinels for unknown speed/heading are normalised to null
 * by {@link toLocationFix}.
 */
export const libraryLocationSchema = z
  .object({
    uuid: z.string().optional(),
    timestamp: z.string().datetime().optional(),
    isMoving: z.boolean().optional(),
    odometer: z.number().optional(),
    event: z.string().optional(),
    coords: z.object({
      latitude: z.number(),
      longitude: z.number(),
      accuracy: z.number().optional(),
      speed: z.number().optional(),
      heading: z.number().optional(),
    }),
    activity: z.object({ type: z.string().optional() }).passthrough().optional(),
    battery: z.object({ level: z.number().optional() }).passthrough().optional(),
  })
  .passthrough();

export type LibraryLocation = z.infer<typeof libraryLocationSchema>;

/**
 * The tracking batch body. With `batchSync` the library POSTs an array under the
 * configured `httpRootProperty` (default `location`); without it, a single
 * object. A bare array is also accepted. All shapes normalise to a list.
 */
export const trackingBatchSchema = z.preprocess((raw): unknown[] => {
  if (Array.isArray(raw)) return raw;
  if (raw !== null && typeof raw === 'object' && 'location' in raw) {
    const loc = (raw as { location: unknown }).location;
    return Array.isArray(loc) ? loc : [loc];
  }
  return [raw];
}, z.array(libraryLocationSchema));

function nullIfNegative(value: number | undefined): number | null {
  return value === undefined || value < 0 ? null : value;
}

/** Map a library location onto the domain {@link LocationFix} (driver/order filled by the use case). */
export function toLocationFix(driverId: string, loc: LibraryLocation): LocationFix {
  return {
    driverId,
    orderId: null,
    uuid: loc.uuid ?? null,
    coords: latLng(loc.coords.latitude, loc.coords.longitude),
    accuracy: loc.coords.accuracy ?? null,
    speed: nullIfNegative(loc.coords.speed),
    heading: nullIfNegative(loc.coords.heading),
    odometer: loc.odometer ?? null,
    isMoving: loc.isMoving ?? true,
    activityType: loc.activity?.type ?? null,
    batteryLevel: loc.battery?.level ?? null,
    event: loc.event ?? null,
    recordedAt: loc.timestamp ? new Date(loc.timestamp) : new Date(),
  };
}
