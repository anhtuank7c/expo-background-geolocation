import BackgroundGeolocation, { type HeadlessEvent } from 'expo-background-geolocation';

/**
 * Registered at module scope so it is present when the OS loads the JS bundle
 * into a headless (no-UI) context on Android: a geofence/activity broadcast or
 * boot into a process where the app's UI has never run.
 *
 * Locations are persisted to SQLite and synced by the native layer whether or
 * not this fires, so no data is lost. This callback is where an app reacts to
 * events while no UI is running.
 *
 * Device-verification aid: besides logging, this writes a recognizable marker
 * row through the library's own insertLocation. A durable row survives the
 * phone being away from adb and a reboot (which clears the logcat ring buffer),
 * so after a field run the headless path can be confirmed by dumping SQLite and
 * finding a row whose extras.headlessMarker is true. Remove this marker write in
 * a real app; the logging alone is the normal shape.
 */
BackgroundGeolocation.registerHeadlessTask(async (event: HeadlessEvent) => {
  console.log(`[headless] ${event.name}`, event.params);
  try {
    await BackgroundGeolocation.insertLocation({
      coords: { latitude: 0, longitude: 0, accuracy: 1 },
      extras: {
        headlessMarker: true,
        event: event.name,
        firedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.log('[headless] marker insert failed', error);
  }
});
