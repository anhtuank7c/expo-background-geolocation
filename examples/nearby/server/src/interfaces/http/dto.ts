import { z } from 'zod';
import type { GeofenceAction, LocationFix } from '../../domain/entities';

/** Map the library's "-1 means unavailable" sentinel to null. */
const nullIfNegative = (n: number | undefined): number | null =>
  n === undefined || n < 0 ? null : n;

// ---- auth / friends / places / sharing ----

export const loginSchema = z.object({
  handle: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[a-zA-Z0-9_.]+$/, 'letters, numbers, _ and . only'),
  name: z.string().min(1).max(64),
});

export const friendRequestSchema = z.object({
  handle: z.string().min(1).max(32),
});

export const sharingSchema = z.object({
  mode: z.enum(['live', 'ghost']),
});

export const placeSchema = z.object({
  name: z.string().min(1).max(64),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMetres: z.number().positive().max(100_000).default(150),
});

// ---- location batch (expo-background-geolocation wire shape) ----

const libraryLocationSchema = z.object({
  uuid: z.string().min(1),
  timestamp: z.string().datetime(),
  isMoving: z.boolean().optional(),
  event: z.enum(['motionchange', 'activitychange', 'geofence']).optional(),
  coords: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().optional(),
    speed: z.number().optional(),
    heading: z.number().optional(),
  }),
  battery: z.object({ level: z.number() }).optional(),
  geofence: z.object({ identifier: z.string(), action: z.enum(['ENTER', 'EXIT']) }).optional(),
});

export type LibraryLocation = z.infer<typeof libraryLocationSchema>;

/**
 * The library posts `{ "location": [ ... ] }` under `httpRootProperty: 'location'`
 * with `batchSync`. Be lenient: accept that envelope, a bare array, or a single
 * object, so a hand-rolled test client works too.
 */
export const trackingBatchSchema = z.preprocess((raw) => {
  if (raw && typeof raw === 'object' && 'location' in raw) {
    const inner = (raw as { location: unknown }).location;
    return Array.isArray(inner) ? inner : [inner];
  }
  return Array.isArray(raw) ? raw : [raw];
}, z.array(libraryLocationSchema).min(1).max(1000));

export function toLocationFix(userId: string, loc: LibraryLocation): LocationFix {
  return {
    userId,
    uuid: loc.uuid,
    coords: { latitude: loc.coords.latitude, longitude: loc.coords.longitude },
    accuracy: nullIfNegative(loc.coords.accuracy),
    speed: nullIfNegative(loc.coords.speed),
    heading: nullIfNegative(loc.coords.heading),
    battery: loc.battery ? nullIfNegative(loc.battery.level) : null,
    isMoving: loc.isMoving ?? false,
    event: loc.event ?? null,
    geofenceId: loc.geofence?.identifier ?? null,
    geofenceAction: (loc.geofence?.action as GeofenceAction | undefined) ?? null,
    recordedAt: new Date(loc.timestamp),
  };
}
