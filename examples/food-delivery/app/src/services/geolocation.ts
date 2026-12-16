import BackgroundGeolocation, {
  type Location,
  type SimulationPoint,
  type Subscription,
} from 'expo-background-geolocation';
import * as ExpoLocation from 'expo-location';
import { API_URL } from '../config';
import type { LatLng } from '../types';

let driverConfigured = false;

/** A neutral default (downtown San Francisco) used only if no fix is obtainable. */
const FALLBACK_COORDS: LatLng = { latitude: 37.7749, longitude: -122.4194 };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('location timeout')), ms)),
  ]);
}

/**
 * Configure the library for the driver and start tracking. This is the whole
 * point of the example: the driver's fixes are uploaded straight to the tracking
 * server, authenticated with the same JWT the REST calls use.
 *
 * - `url` + `httpRootProperty: 'location'` + `batchSync` → the server's
 *   `POST /api/v1/tracking/batch` receives `{ "location": [ … ] }`.
 * - `authorization.accessToken` → every upload carries `Authorization: Bearer …`.
 * - a small `distanceFilter` + `autoSyncThreshold: 1` → fixes flush in near
 *   real-time, so the customer's map and ETA feel live while the driver walks.
 *
 * Surviving force-quit is out of scope for the library, so `stopOnTerminate` is
 * left at its honest default rather than pretending otherwise.
 */
export async function startDriverTracking(token: string): Promise<void> {
  await BackgroundGeolocation.ready({
    // Motion / sampling — tuned for a person walking, so the route updates often.
    distanceFilter: 10,
    stopTimeout: 5,
    // HTTP sync → the tracking server, as close to real-time as batching allows.
    url: `${API_URL}/api/v1/tracking/batch`,
    httpRootProperty: 'location',
    batchSync: true,
    autoSync: true,
    autoSyncThreshold: 1,
    authorization: { strategy: 'Bearer', accessToken: token },
    // Android foreground service notification shown while delivering.
    notification: {
      title: 'Delivery in progress',
      text: 'Sharing your location with the customer',
    },
    startOnBoot: false,
    stopOnTerminate: true,
  });
  driverConfigured = true;

  // Prominent disclosure + runtime prompt (handled by the library on Android).
  await BackgroundGeolocation.requestPermission();
  await BackgroundGeolocation.start();
}

export async function stopDriverTracking(): Promise<void> {
  if (!driverConfigured) return;
  await BackgroundGeolocation.stop();
}

/**
 * Configure the driver exactly as live tracking does, then replay a route as
 * simulated GPS instead of starting real hardware. The uploads, customer map
 * and ETA behave identically; the fixes just come from the route rather than
 * the device, so the whole flow can be tested without walking outside. Every
 * uploaded fix carries `mock: true`.
 */
export async function startDriverSimulation(
  token: string,
  route: SimulationPoint[],
  options: {
    speed?: number;
    interval?: number;
    loop?: boolean;
    useRecordedTime?: boolean;
    timeScale?: number;
  } = {},
): Promise<void> {
  await BackgroundGeolocation.ready({
    distanceFilter: 10,
    stopTimeout: 5,
    url: `${API_URL}/api/v1/tracking/batch`,
    httpRootProperty: 'location',
    batchSync: true,
    autoSync: true,
    autoSyncThreshold: 1,
    authorization: { strategy: 'Bearer', accessToken: token },
    notification: {
      title: 'Delivery in progress (simulated)',
      text: 'Replaying a route for testing',
    },
    startOnBoot: false,
    stopOnTerminate: true,
  });
  driverConfigured = true;
  await BackgroundGeolocation.requestPermission();
  await BackgroundGeolocation.startSimulation(route, { speed: 8, interval: 1000, ...options });
}

export async function stopDriverSimulation(): Promise<void> {
  if (!driverConfigured) return;
  await BackgroundGeolocation.stopSimulation();
}

/** Subscribe to the driver's own live fixes, for the driver's on-screen map. */
export function onDriverLocation(cb: (coords: LatLng, isMoving: boolean) => void): Subscription {
  return BackgroundGeolocation.onLocation((loc: Location) => {
    cb({ latitude: loc.coords.latitude, longitude: loc.coords.longitude }, loc.isMoving);
  });
}

/**
 * One-shot current position for the customer, used as the delivery dropoff when
 * placing an order. Uses expo-location's foreground fix (the fused/network
 * provider), which locks quickly — including indoors — rather than the tracking
 * library's full background-permission flow, which a customer does not need.
 *
 * It never hangs: a balanced-accuracy fix (bounded by a timeout), then the
 * last-known position, then a neutral default. Outdoors this is the real GPS
 * location; at a desk it degrades gracefully so the demo still runs.
 */
export async function getCurrentCoords(): Promise<LatLng> {
  try {
    const { status } = await ExpoLocation.requestForegroundPermissionsAsync();
    if (status === 'granted') {
      const pos = await withTimeout(
        ExpoLocation.getCurrentPositionAsync({ accuracy: ExpoLocation.Accuracy.Balanced }),
        12_000,
      );
      return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    }
  } catch {
    // fall through to last-known / default
  }
  try {
    const last = await ExpoLocation.getLastKnownPositionAsync();
    if (last) return { latitude: last.coords.latitude, longitude: last.coords.longitude };
  } catch {
    // ignore
  }
  return FALLBACK_COORDS;
}
