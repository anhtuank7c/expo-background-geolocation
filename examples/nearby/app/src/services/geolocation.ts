import BackgroundGeolocation from 'expo-background-geolocation';
import { API_URL } from '../config';
import type { Place } from '../types';

let configured = false;

/**
 * Configure the library for continuous friend location sharing and start it.
 * The device's fixes upload straight to the Nearby server, authenticated with
 * the same JWT the REST calls use.
 *
 * - `url` + `httpRootProperty: 'location'` + `batchSync` → the server's
 *   `POST /api/v1/tracking/batch` receives `{ "location": [ … ] }`.
 * - `authorization.accessToken` → every upload carries `Authorization: Bearer …`.
 * - A moderate `distanceFilter` and motion-based stop detection keep this
 *   battery-friendly for all-day sharing; the hardware idles while stationary.
 *
 * Ghost mode is a server-side concern: the device keeps tracking (so the user
 * keeps their own history and resumes instantly), and the server masks the
 * position from friends. Surviving force-quit is out of the library's scope, so
 * `stopOnTerminate` keeps its honest default.
 */
export async function startSharing(token: string): Promise<void> {
  await BackgroundGeolocation.ready({
    distanceFilter: 25,
    stopTimeout: 5,
    url: `${API_URL}/api/v1/tracking/batch`,
    httpRootProperty: 'location',
    batchSync: true,
    autoSync: true,
    autoSyncThreshold: 5,
    authorization: { strategy: 'Bearer', accessToken: token },
    notification: {
      title: 'Nearby',
      text: 'Sharing your location with friends',
    },
    startOnBoot: false,
    stopOnTerminate: true,
  });
  configured = true;

  // Prominent disclosure + runtime prompt (handled by the library on Android).
  await BackgroundGeolocation.requestPermission();
  await BackgroundGeolocation.start();
}

export async function stopSharing(): Promise<void> {
  if (!configured) return;
  await BackgroundGeolocation.stop();
}

/**
 * Mirror the user's places onto the device as geofences. The identifier is the
 * server-side place id, so a crossing uploads with `event: 'geofence'` and that
 * id, which the server turns into a friend-facing "arrived / left" event — even
 * while the app is backgrounded (the library persists and uploads with no JS).
 */
export async function syncPlaceGeofences(places: Place[]): Promise<void> {
  if (!configured) return;
  const existing = await BackgroundGeolocation.getGeofences();
  if (existing.length > 0) {
    await BackgroundGeolocation.removeGeofences(existing.map((g) => g.identifier));
  }
  if (places.length === 0) return;
  await BackgroundGeolocation.addGeofences(
    places.map((p) => ({
      identifier: p.id,
      latitude: p.center.latitude,
      longitude: p.center.longitude,
      radius: Math.max(p.radiusMetres, 100), // platforms treat tiny radii poorly
      notifyOnEntry: true,
      notifyOnExit: true,
    })),
  );
}
