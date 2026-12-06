import BackgroundGeolocation, { type HeadlessEvent } from 'expo-background-geolocation';

/**
 * Registered at module scope so it is present when the OS loads the JS bundle
 * into a headless (no-UI) context on Android.
 *
 * Locations are persisted to SQLite and synced by the native layer whether or
 * not this fires, so no data is lost. This callback is where an app reacts to
 * events while no UI is running. Android headless dispatch is still a work in
 * progress in the library (see the roadmap); the registration is here so the
 * example is wired the way a real app would be.
 */
BackgroundGeolocation.registerHeadlessTask(async (event: HeadlessEvent) => {
  console.log(`[headless] ${event.name}`, event.params);
  await Promise.resolve();
});
