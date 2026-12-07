import BackgroundGeolocation from 'expo-background-geolocation';
import { API_URL } from '../config';

let configured = false;

/**
 * Configure the library for the driver and start tracking. This is the whole
 * point of the example: the driver's fixes are uploaded straight to the tracking
 * server, authenticated with the same JWT the REST calls use.
 *
 * - `url` + `httpRootProperty: 'location'` + `batchSync` → the server's
 *   `POST /api/v1/tracking/batch` receives `{ "location": [ … ] }`.
 * - `authorization.accessToken` → every upload carries `Authorization: Bearer …`.
 * - `autoSync` + a small `autoSyncThreshold` → fixes flush in near-real-time
 *   while batching enough to be battery- and network-friendly.
 *
 * Surviving force-quit is out of scope for the library, so `stopOnTerminate` is
 * left at its honest default rather than pretending otherwise.
 */
export async function startDriverTracking(token: string): Promise<void> {
  await BackgroundGeolocation.ready({
    // Motion / sampling
    distanceFilter: 10,
    stopTimeout: 5,
    // HTTP sync → the tracking server
    url: `${API_URL}/api/v1/tracking/batch`,
    httpRootProperty: 'location',
    batchSync: true,
    autoSync: true,
    autoSyncThreshold: 5,
    authorization: { strategy: 'Bearer', accessToken: token },
    // Android foreground service notification shown while delivering
    notification: {
      title: 'Delivery in progress',
      text: 'Sharing your location with the customer',
    },
    startOnBoot: false,
    stopOnTerminate: true,
  });
  configured = true;

  // Prominent disclosure + runtime prompt (handled by the library on Android).
  await BackgroundGeolocation.requestPermission();
  await BackgroundGeolocation.start();
}

export async function stopDriverTracking(): Promise<void> {
  if (!configured) return;
  await BackgroundGeolocation.stop();
}
