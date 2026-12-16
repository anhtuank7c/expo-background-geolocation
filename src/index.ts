import { AppRegistry, Platform } from 'react-native';

import Native from './BackgroundGeolocationModule';
import type {
  Config,
  CurrentPositionRequest,
  Geofence,
  Location,
  ProviderState,
  Sensors,
  SimulationOptions,
  SimulationPoint,
  SQLQuery,
  State,
  Subscription,
  WatchPositionRequest,
  ActivityChangeEvent,
  AuthorizationStatus,
  AutoStartState,
  ConnectivityChangeEvent,
  EnabledChangeEvent,
  GeofenceEvent,
  GeofencesChangeEvent,
  HttpEvent,
  LocationErrorEvent,
  MotionChangeEvent,
  Permission,
  PowerSaveChangeEvent,
  ProviderChangeEvent,
} from './types';

export * from './types';
export { parseGpx } from './gpx';

const HEADLESS_TASK_NAME = 'ExpoBackgroundGeolocation';

/** Shape delivered to a headless task. `name` is the originating event. */
export interface HeadlessEvent<T = unknown> {
  name: string;
  params: T;
  /** @internal — used to signal completion back to the native layer. */
  _taskId?: number;
}

export type HeadlessTask = (event: HeadlessEvent) => Promise<void>;

/**
 * expo-background-geolocation
 *
 * Battery-conscious background location tracking. The native layer runs a
 * two-state motion machine (moving / stationary): while stationary it holds a
 * geofence around the last fix and keeps the location hardware off entirely.
 *
 * Call `ready()` once at app start before anything else.
 */
export class BackgroundGeolocation {
  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Apply configuration and restore persisted state. Idempotent: safe to call
   * on every app launch, including a launch triggered by a background event.
   *
   * Config persists natively, so a cold start after process death resumes with
   * the previous settings. Pass `reset: true` to discard them.
   */
  static ready(config: Config = {}): Promise<State> {
    return Native.ready(normalizeConfig(config));
  }

  /** Merge a partial config into the running state. */
  static setConfig(config: Config): Promise<State> {
    return Native.setConfig(normalizeConfig(config));
  }

  /** Discard persisted config, then apply `config` over the defaults. */
  static reset(config?: Config): Promise<State> {
    return Native.reset(config ? normalizeConfig(config) : {});
  }

  static getState(): Promise<State> {
    return Native.getState();
  }

  /**
   * Begin tracking.
   *
   * Android: this starts a foreground service. The platform forbids *creating*
   * a location foreground service from the background unless
   * ACCESS_BACKGROUND_LOCATION is granted, so call this while your app is
   * visible, or request background permission first.
   */
  static start(): Promise<State> {
    return Native.start();
  }

  static stop(): Promise<State> {
    return Native.stop();
  }

  /**
   * Monitor geofences only — no continuous location updates and no foreground
   * service on Android. Dramatically cheaper than full tracking.
   */
  static startGeofences(): Promise<State> {
    return Native.startGeofences();
  }

  // -------------------------------------------------------------------------
  // Motion state
  // -------------------------------------------------------------------------

  /**
   * Force the state machine into moving (`true`) or stationary (`false`),
   * bypassing stop detection for this transition.
   */
  static changePace(isMoving: boolean): Promise<State> {
    return Native.changePace(isMoving);
  }

  // -------------------------------------------------------------------------
  // Simulation (testing aid)
  // -------------------------------------------------------------------------

  /**
   * Replay a route as simulated location fixes, for testing without moving.
   *
   * Starts tracking (if not already running) and feeds the given route through
   * the real pipeline: the motion machine, odometer, elastic distance filter,
   * SQLite persistence and HTTP sync all run exactly as they would for real GPS.
   * Every emitted {@link Location} carries `mock: true`, and persisted rows are
   * tagged the same way so a server can tell simulated data apart.
   *
   * This does **not** exercise real platform GPS, the motion/activity sensors,
   * geofence wake or Doze survival — those still need a real device moving. Any
   * geofences you have added keep monitoring the device's *actual* position, not
   * the simulated one. Needs location permission (it runs the full foreground
   * service). Call {@link stopSimulation} to end it.
   *
   * Pass a constant `speed` (see {@link SIMULATION_SPEED_PRESETS} for per-mode
   * values), or set `options.useRecordedTime` to replay a route whose points
   * carry `timestamp`s (e.g. {@link parseGpx} output) at its recorded pace.
   *
   * @param route Ordered points (2+) to travel through.
   * @param options Speed or recorded-time pacing, cadence, looping, accuracy.
   */
  static startSimulation(route: SimulationPoint[], options: SimulationOptions = {}): Promise<State> {
    if (!Array.isArray(route) || route.length < 2) {
      throw new Error('[BackgroundGeolocation] startSimulation needs a route of at least 2 points');
    }
    return Native.startSimulation({ route, ...options });
  }

  /** Stop a running route simulation and end the tracking session. */
  static stopSimulation(): Promise<State> {
    return Native.stopSimulation();
  }

  // -------------------------------------------------------------------------
  // Geolocation
  // -------------------------------------------------------------------------

  static getCurrentPosition(options: CurrentPositionRequest = {}): Promise<Location> {
    return Native.getCurrentPosition(options);
  }

  /**
   * Continuous high-frequency updates, independent of the state machine.
   * Intended for short foreground bursts — it defeats all battery heuristics.
   * Remember to remove the returned subscription.
   */
  static async watchPosition(
    callback: (location: Location) => void,
    options: WatchPositionRequest = {},
  ): Promise<Subscription> {
    const sub = Native.addListener('location', callback);
    try {
      const watchId = await Native.watchPosition(options);
      return {
        remove: () => {
          sub.remove();
          void Native.stopWatchPosition(watchId);
        },
      };
    } catch (error) {
      sub.remove();
      throw error;
    }
  }

  // -------------------------------------------------------------------------
  // Odometer
  // -------------------------------------------------------------------------

  static getOdometer(): Promise<number> {
    return Native.getOdometer();
  }

  static setOdometer(value: number): Promise<number> {
    return Native.setOdometer(value);
  }

  static resetOdometer(): Promise<number> {
    return Native.setOdometer(0);
  }

  // -------------------------------------------------------------------------
  // Geofencing
  // -------------------------------------------------------------------------

  static addGeofence(geofence: Geofence): Promise<boolean> {
    warnOnSmallRadius([geofence]);
    return Native.addGeofence(geofence);
  }

  static addGeofences(geofences: Geofence[]): Promise<boolean> {
    warnOnSmallRadius(geofences);
    return Native.addGeofences(geofences);
  }

  static removeGeofence(identifier: string): Promise<boolean> {
    return Native.removeGeofence(identifier);
  }

  static removeGeofences(identifiers: string[] = []): Promise<boolean> {
    return Native.removeGeofences(identifiers);
  }

  static getGeofences(): Promise<Geofence[]> {
    return Native.getGeofences();
  }

  static getGeofence(identifier: string): Promise<Geofence | null> {
    return Native.getGeofence(identifier);
  }

  static geofenceExists(identifier: string): Promise<boolean> {
    return Native.geofenceExists(identifier);
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  static getLocations(query: SQLQuery = {}): Promise<Location[]> {
    return Native.getLocations(query);
  }

  static getCount(): Promise<number> {
    return Native.getCount();
  }

  static insertLocation(location: Partial<Location>): Promise<string> {
    return Native.insertLocation(location);
  }

  static destroyLocation(uuid: string): Promise<boolean> {
    return Native.destroyLocation(uuid);
  }

  static destroyLocations(): Promise<boolean> {
    return Native.destroyLocations();
  }

  /** Flush the queue to `config.url`. Resolves with the records uploaded. */
  static sync(): Promise<Location[]> {
    return Native.sync();
  }

  // -------------------------------------------------------------------------
  // Permissions & device state
  // -------------------------------------------------------------------------

  /**
   * Request location permission.
   *
   * On Android 10+ background location must be requested in a second, separate
   * prompt after foreground permission is granted; the native layer sequences
   * this for you and resolves once both have been answered.
   */
  static requestPermission(permission: Permission | null = null): Promise<AuthorizationStatus> {
    return Native.requestPermission(permission);
  }

  /** iOS 14+: ask for temporary full accuracy using an Info.plist purpose key. */
  static requestTemporaryFullAccuracy(purpose: string): Promise<number> {
    return Native.requestTemporaryFullAccuracy(purpose);
  }

  static getProviderState(): Promise<ProviderState> {
    return Native.getProviderState();
  }

  /** Which motion sensors this device exposes. Diagnostic; never changes. */
  static getSensors(): Promise<Sensors> {
    return Native.getSensors();
  }

  static isPowerSaveMode(): Promise<boolean> {
    return Native.isPowerSaveMode();
  }

  /** Android only. Resolves `true` on iOS. */
  static isIgnoringBatteryOptimizations(): Promise<boolean> {
    return Native.isIgnoringBatteryOptimizations();
  }

  /**
   * Whether the OEM "auto-start" / background-launch switch is enabled for this
   * app — the other half of the Doze wake-up fix on Xiaomi and peers, which
   * {@link isIgnoringBatteryOptimizations} does not cover.
   *
   * Unlike the battery-optimization exemption, most OEMs expose **no** API to
   * read this, so the result is a tri-state:
   * - `'enabled'` / `'disabled'` — readable and in that state (currently MIUI /
   *   Xiaomi only, via a reflected app-op).
   * - `'unknown'` — no readable switch on this device (non-MIUI, or a ROM that
   *   moved the hidden API). **Do not** treat `'unknown'` as "off"; you cannot
   *   tell, so fall back to guiding the user (see `openSettings('autostart')`
   *   and the per-vendor pages at `dontkillmyapp.com/<vendor>`).
   *
   * Lets onboarding nudge the user until auto-start is on, rather than sending
   * them to the settings screen blind. Android only; resolves `'unknown'` on iOS.
   */
  static isAutoStartEnabled(): Promise<AutoStartState> {
    return Native.isAutoStartEnabled();
  }

  /**
   * Ask the OS to exempt the app from battery optimization (Android Doze).
   *
   * On Doze-aggressive OEMs (Xiaomi/MIUI, Oppo, Vivo, Huawei) the stationary
   * wake-up path — the geofence exit and activity-transition broadcasts that
   * resume tracking after the user goes still — is not delivered to an app that
   * the OS has put to sleep. The exemption is what keeps that path alive, so a
   * real app should request it once, after `requestPermission`, as part of
   * onboarding. Pair it with {@link openSettings}`('autostart')` on those OEMs.
   *
   * Resolves `true` when the app is **already** exempt (nothing was shown).
   * Otherwise it opens the system prompt — the one-tap dialog if the app
   * declares `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (config plugin:
   * `enableBatteryOptimizationExemption: true`), or the battery-optimization
   * settings list if it does not — and resolves `false`; re-check with
   * {@link isIgnoringBatteryOptimizations} after the user returns.
   *
   * Android only. Resolves `true` on iOS (no equivalent).
   */
  static requestIgnoreBatteryOptimizations(): Promise<boolean> {
    return Native.requestIgnoreBatteryOptimizations();
  }

  /**
   * Open a system settings screen. `'autostart'` targets the OEM auto-start /
   * background-launch manager (MIUI, ColorOS, FuntouchOS, EMUI, …) when one is
   * known, falling back to the app details page; on stock Android and iOS it is
   * the app details / settings page. Resolves whether a screen was launched.
   */
  static openSettings(
    target: 'application' | 'location' | 'batteryOptimization' | 'autostart' = 'application',
  ): Promise<boolean> {
    return Native.openSettings(target);
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  static onLocation(
    success: (location: Location) => void,
    failure?: (error: LocationErrorEvent) => void,
  ): Subscription {
    const subs = [Native.addListener('location', success)];
    if (failure) subs.push(Native.addListener('locationerror', failure));
    return { remove: () => subs.forEach((s) => s.remove()) };
  }

  static onMotionChange(cb: (e: MotionChangeEvent) => void): Subscription {
    return Native.addListener('motionchange', cb);
  }

  static onActivityChange(cb: (e: ActivityChangeEvent) => void): Subscription {
    return Native.addListener('activitychange', cb);
  }

  static onProviderChange(cb: (e: ProviderChangeEvent) => void): Subscription {
    return Native.addListener('providerchange', cb);
  }

  static onGeofence(cb: (e: GeofenceEvent) => void): Subscription {
    return Native.addListener('geofence', cb);
  }

  static onGeofencesChange(cb: (e: GeofencesChangeEvent) => void): Subscription {
    return Native.addListener('geofenceschange', cb);
  }

  static onHttp(cb: (e: HttpEvent) => void): Subscription {
    return Native.addListener('http', cb);
  }

  static onConnectivityChange(cb: (e: ConnectivityChangeEvent) => void): Subscription {
    return Native.addListener('connectivitychange', cb);
  }

  static onPowerSaveChange(cb: (e: PowerSaveChangeEvent) => void): Subscription {
    return Native.addListener('powersavechange', cb);
  }

  static onEnabledChange(cb: (e: EnabledChangeEvent) => void): Subscription {
    return Native.addListener('enabledchange', cb);
  }

  // -------------------------------------------------------------------------
  // Headless (Android)
  // -------------------------------------------------------------------------

  /**
   * Register a task that receives events while no UI is running (Android only).
   * Must be called at module scope — not inside a component — because the JS
   * bundle is loaded fresh in the headless context.
   */
  static registerHeadlessTask(task: HeadlessTask): void {
    if (Platform.OS !== 'android') return;
    AppRegistry.registerHeadlessTask(HEADLESS_TASK_NAME, () => async (event: HeadlessEvent) => {
      const taskId = event._taskId;
      try {
        await task(event);
      } finally {
        if (typeof taskId === 'number') {
          await Native.finishHeadlessTask(taskId);
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The native layers want plain, fully-resolved values. Centralising the
 * massaging here keeps both platforms from having to guess.
 */
function normalizeConfig(config: Config): Config {
  const out: Config = { ...config };
  if (out.distanceFilter != null && out.distanceFilter < 0) {
    throw new Error('[BackgroundGeolocation] distanceFilter must be >= 0');
  }
  if (out.stationaryRadius != null && out.stationaryRadius < 25) {
    console.warn(
      '[BackgroundGeolocation] stationaryRadius below 25m is not honoured by ' +
        'either platform and will produce false exits from GPS jitter.',
    );
  }
  if (out.url && !/^https?:\/\//.test(out.url)) {
    throw new Error('[BackgroundGeolocation] config.url must be an absolute http(s) URL');
  }
  return out;
}

function warnOnSmallRadius(geofences: Geofence[]): void {
  for (const g of geofences) {
    if (g.radius < 100) {
      console.warn(
        `[BackgroundGeolocation] geofence "${g.identifier}" has radius ${g.radius}m. ` +
          'Both platforms degrade badly below 100m; 150m+ is recommended.',
      );
    }
  }
}

export default BackgroundGeolocation;
