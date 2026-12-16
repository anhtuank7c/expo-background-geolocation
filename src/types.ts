/**
 * Public type surface for expo-background-geolocation.
 *
 * Design note: these are deliberately *not* copied from any third-party package.
 * Naming follows the de-facto conventions of this library category so that
 * migration is readable, but the shapes are our own.
 */

// ---------------------------------------------------------------------------
// Enums (const objects + union types: usable as values at runtime, unlike
// TypeScript `enum`, which does not survive Babel's isolatedModules cleanly)
// ---------------------------------------------------------------------------

export const DesiredAccuracy = {
  /** Highest available. GPS + network. Heaviest battery cost. */
  Navigation: -2,
  High: -1,
  Medium: 10,
  Low: 100,
  VeryLow: 1000,
} as const;
export type DesiredAccuracy = (typeof DesiredAccuracy)[keyof typeof DesiredAccuracy];

export const LogLevel = {
  Off: 0,
  Error: 1,
  Warning: 2,
  Info: 3,
  Debug: 4,
  Verbose: 5,
} as const;
export type LogLevel = (typeof LogLevel)[keyof typeof LogLevel];

export const AuthorizationStatus = {
  NotDetermined: 0,
  Restricted: 1,
  Denied: 2,
  /** iOS: Always. Android: ACCESS_BACKGROUND_LOCATION granted. */
  Always: 3,
  /** iOS: WhenInUse. Android: foreground location only. */
  WhenInUse: 4,
} as const;
export type AuthorizationStatus = (typeof AuthorizationStatus)[keyof typeof AuthorizationStatus];

export const AccuracyAuthorization = {
  Full: 0,
  Reduced: 1,
} as const;
export type AccuracyAuthorization = (typeof AccuracyAuthorization)[keyof typeof AccuracyAuthorization];

/** What the device is doing, as reported by platform activity recognition. */
export const ActivityType = {
  Still: 'still',
  Walking: 'walking',
  Running: 'running',
  OnBicycle: 'on_bicycle',
  InVehicle: 'in_vehicle',
  OnFoot: 'on_foot',
  Unknown: 'unknown',
} as const;
export type ActivityType = (typeof ActivityType)[keyof typeof ActivityType];

/** iOS CLActivityType hint — lets CoreLocation tune its own heuristics. */
export const MotionActivityType = {
  Other: 'other',
  AutomotiveNavigation: 'automotiveNavigation',
  Fitness: 'fitness',
  OtherNavigation: 'otherNavigation',
  Airborne: 'airborne',
} as const;
export type MotionActivityType = (typeof MotionActivityType)[keyof typeof MotionActivityType];

/**
 * Android only. Which location provider backs continuous updates and single
 * fixes. See {@link Config.locationProvider}.
 */
export const LocationProvider = {
  /** Play Services if available, else the framework LocationManager. */
  Auto: 'auto',
  /** Force Google Play Services' FusedLocationProvider (errors if absent). */
  Gms: 'gms',
  /** Force the framework LocationManager — runs on a GMS-free device. */
  Android: 'android',
} as const;
export type LocationProvider = (typeof LocationProvider)[keyof typeof LocationProvider];

export const TrackingMode = {
  /** Full location tracking with the motion state machine. */
  Location: 1,
  /** Geofences only. No continuous location updates. Much cheaper. */
  Geofence: 0,
} as const;
export type TrackingMode = (typeof TrackingMode)[keyof typeof TrackingMode];

export const GeofenceAction = {
  Enter: 'ENTER',
  Exit: 'EXIT',
  Dwell: 'DWELL',
} as const;
export type GeofenceAction = (typeof GeofenceAction)[keyof typeof GeofenceAction];

export const HttpMethod = {
  Post: 'POST',
  Put: 'PUT',
  Patch: 'PATCH',
} as const;
export type HttpMethod = (typeof HttpMethod)[keyof typeof HttpMethod];

export const Permission = {
  /** Request foreground + background location together (platform-appropriate). */
  Location: 'location',
  /** Activity recognition / motion only. */
  Motion: 'motion',
} as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

/** The motion state machine's current state. See docs/state-machine.md. */
export const MotionState = {
  /** Tracking is off. */
  Stopped: 'stopped',
  /** Continuous location updates are active. */
  Moving: 'moving',
  /** Location updates are off; waiting on a stationary-geofence exit. */
  Stationary: 'stationary',
} as const;
export type MotionState = (typeof MotionState)[keyof typeof MotionState];

export const LocationError = {
  Unknown: 0,
  PermissionDenied: 1,
  LocationUnavailable: 2,
  Timeout: 3,
  LocationServicesDisabled: 4,
} as const;
export type LocationError = (typeof LocationError)[keyof typeof LocationError];

// ---------------------------------------------------------------------------
// Data shapes
// ---------------------------------------------------------------------------

export interface Coords {
  latitude: number;
  longitude: number;
  accuracy: number;
  /** metres above the WGS-84 ellipsoid. */
  altitude?: number;
  altitudeAccuracy?: number;
  /** metres/second. -1 when unavailable. */
  speed?: number;
  speedAccuracy?: number;
  /** degrees from true north. -1 when unavailable. */
  heading?: number;
  headingAccuracy?: number;
}

export interface MotionActivity {
  type: ActivityType;
  /** 0-100. Android reports a real confidence; iOS is bucketed to 100/50/0. */
  confidence: number;
}

export interface BatteryState {
  isCharging: boolean;
  /** 0.0 - 1.0, or -1 when unavailable. */
  level: number;
}

export interface Location {
  /** Stable client-side id. Also the primary key in the persistence queue. */
  uuid: string;
  /** ISO-8601, UTC. */
  timestamp: string;
  /** Device clock skew is real; this is the elapsed-realtime age in ms. */
  age?: number;
  coords: Coords;
  activity: MotionActivity;
  battery: BatteryState;
  /** Metres travelled since the odometer was last reset. */
  odometer: number;
  /** True for the single fix that accompanies a motionchange transition. */
  isMoving: boolean;
  /**
   * What produced this record, when it was not an ordinary tracked fix:
   * `'motionchange'` (a stationary↔moving transition — the `isMoving: true` one
   * is a wake), `'activitychange'` (an activity-recognition transition), or
   * `'geofence'` (a geofence crossing; see `geofence`). Absent on plain fixes.
   * Persisted natively, so a background trace is auditable without a JS listener.
   */
  event?: 'motionchange' | 'activitychange' | 'geofence';
  /** Present only on locations produced by a geofence transition. */
  geofence?: {
    identifier: string;
    action: GeofenceAction;
    extras?: Record<string, unknown>;
  };
  /** True when this fix came from getCurrentPosition rather than the tracker. */
  sample?: boolean;
  /**
   * True when this fix was produced by {@link BackgroundGeolocation.startSimulation}
   * (a replayed route) rather than real location hardware. Absent on genuine
   * fixes. Persisted and sent on HTTP sync, so a server can tell test data apart.
   */
  mock?: boolean;
  extras?: Record<string, unknown>;
  /** Raw clocks, in ms. Present only when `enableTimestampMeta` is set. */
  timestampMeta?: { time: number; systemTime: number };
}

/** One point of a simulated route. */
export interface SimulationPoint {
  latitude: number;
  longitude: number;
  /**
   * Epoch milliseconds for this point, from a GPX `<time>` tag. Optional: only
   * used when {@link SimulationOptions.useRecordedTime} is set and every point
   * carries one, to replay the route at its recorded speed profile.
   */
  timestamp?: number;
}

/**
 * Travel modes with a sensible constant speed (metres per second) for
 * {@link SIMULATION_SPEED_PRESETS}. Pick one to replay the same route at a
 * different pace; the library imposes no modes of its own, these are a
 * convenience.
 */
export type SimulationMode = 'walk' | 'run' | 'cycle' | 'motorbike' | 'car' | 'horse';

/**
 * Rough steady speeds per travel mode, in metres per second, for driving
 * {@link SimulationOptions.speed}. Approximate cruising paces, not limits.
 */
export const SIMULATION_SPEED_PRESETS: Record<SimulationMode, number> = {
  walk: 1.4, // ~5 km/h
  run: 3.0, // ~11 km/h
  cycle: 5.5, // ~20 km/h
  motorbike: 11.0, // ~40 km/h
  car: 14.0, // ~50 km/h
  horse: 4.0, // ~14 km/h, trotting
};

/** Options for {@link BackgroundGeolocation.startSimulation}. */
export interface SimulationOptions {
  /**
   * Travel speed along the route, in metres per second. Default 8 (~29 km/h).
   * Keep it above `stopSpeedThreshold` (default 0.8) or the motion machine will
   * detect a stop and end the replay. Ignored when `useRecordedTime` drives the
   * pace from the route's own timestamps. See {@link SIMULATION_SPEED_PRESETS}
   * for per-mode values.
   */
  speed?: number;
  /** Milliseconds between emitted fixes. Default 1000. */
  interval?: number;
  /** Restart from the first point after reaching the last. Default false. */
  loop?: boolean;
  /** Reported horizontal accuracy of each fix, in metres. Default 5. */
  accuracy?: number;
  /**
   * Replay at the route's recorded speed profile (varying pace, accelerations)
   * instead of a constant `speed`. Takes effect only when every point carries a
   * `timestamp` (e.g. a GPX track with `<time>` tags); otherwise it falls back
   * to constant `speed`. Default false.
   */
  useRecordedTime?: boolean;
  /**
   * Multiplier on recorded time when `useRecordedTime` is set: 1 plays in real
   * time, 10 plays a recorded trip ten times faster. Ignored otherwise.
   * Default 1.
   */
  timeScale?: number;
}

export interface Geofence {
  identifier: string;
  latitude: number;
  longitude: number;
  /** metres. Platforms behave poorly below ~100m; we warn under that. */
  radius: number;
  notifyOnEntry?: boolean;
  notifyOnExit?: boolean;
  notifyOnDwell?: boolean;
  /** milliseconds. Only meaningful with notifyOnDwell. */
  loiteringDelay?: number;
  extras?: Record<string, unknown>;
}

/**
 * Result of {@link BackgroundGeolocation.isAutoStartEnabled}.
 *
 * - `'enabled'` / `'disabled'` — the OEM auto-start switch is readable and in
 *   that state (currently MIUI / Xiaomi only).
 * - `'unknown'` — the OEM has no readable auto-start op, or the ROM moved the
 *   hidden API. Never treat `'unknown'` as "off": you genuinely cannot tell.
 */
export type AutoStartState = 'enabled' | 'disabled' | 'unknown';

export interface ProviderState {
  enabled: boolean;
  gps: boolean;
  network: boolean;
  status: AuthorizationStatus;
  accuracyAuthorization: AccuracyAuthorization;
}

/**
 * Result of {@link BackgroundGeolocation.getSensors}: which motion sensors the
 * device exposes. `platform` is `'android'` or `'ios'`; the remaining keys are
 * presence flags. `motionHardware` is iOS-only (the M-series motion
 * coprocessor); `significantMotion` is Android-only.
 */
export interface Sensors {
  platform: 'android' | 'ios';
  accelerometer: boolean;
  gyroscope: boolean;
  magnetometer: boolean;
  motionHardware?: boolean;
  significantMotion?: boolean;
}

export interface State extends Config {
  /** True once ready() has resolved. */
  enabled: boolean;
  trackingMode: TrackingMode;
  motionState: MotionState;
  odometer: number;
  /** Count of unsynced records in the persistence queue. */
  pendingCount: number;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface MotionChangeEvent {
  isMoving: boolean;
  location: Location;
}

export interface ActivityChangeEvent extends MotionActivity {}

export interface GeofenceEvent {
  identifier: string;
  action: GeofenceAction;
  location: Location;
  extras?: Record<string, unknown>;
}

export interface GeofencesChangeEvent {
  /** Geofences now being monitored by the OS. */
  on: Geofence[];
  /** Identifiers removed from OS monitoring (e.g. outside the active radius). */
  off: string[];
}

export interface HttpEvent {
  success: boolean;
  status: number;
  responseText: string;
}

export interface ProviderChangeEvent extends ProviderState {}

export interface ConnectivityChangeEvent {
  connected: boolean;
}

export interface PowerSaveChangeEvent {
  isPowerSaveMode: boolean;
}

export interface EnabledChangeEvent {
  enabled: boolean;
}

export interface LocationErrorEvent {
  code: LocationError;
  message: string;
}

/** Payload map consumed by the native event emitter. Keys are the event names. */
export type BackgroundGeolocationEvents = {
  location: (location: Location) => void;
  locationerror: (event: LocationErrorEvent) => void;
  motionchange: (event: MotionChangeEvent) => void;
  activitychange: (event: ActivityChangeEvent) => void;
  providerchange: (event: ProviderChangeEvent) => void;
  geofence: (event: GeofenceEvent) => void;
  geofenceschange: (event: GeofencesChangeEvent) => void;
  http: (event: HttpEvent) => void;
  connectivitychange: (event: ConnectivityChangeEvent) => void;
  powersavechange: (event: PowerSaveChangeEvent) => void;
  enabledchange: (event: EnabledChangeEvent) => void;
};

export type EventName = keyof BackgroundGeolocationEvents;

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface NotificationConfig {
  title?: string;
  text?: string;
  /** #RRGGBB */
  color?: string;
  /** Drawable name, e.g. "ic_stat_tracking". Must exist in the app's res. */
  smallIcon?: string;
  largeIcon?: string;
  channelName?: string;
  channelId?: string;
  /** -2 (min) .. 2 (max), mapping to NotificationCompat priorities. */
  priority?: -2 | -1 | 0 | 1 | 2;
  /** Hide the "stop tracking" action from the notification. */
  hideStopAction?: boolean;
}

/**
 * Android-only prominent disclosure shown **before** the background-location
 * runtime prompt — a Google Play requirement for `ACCESS_BACKGROUND_LOCATION`.
 * When set (a non-empty `message`), `requestPermission()` shows this dialog
 * before redirecting to the background-location prompt; the positive action
 * proceeds, the negative one resolves without background access.
 *
 * To pass Play review the `message` must contain the word **"location"** and one
 * of **"background"**, **"when the app is closed"**, **"always in use"** or
 * **"when the app is not in use"**; a warning is logged if it does not.
 * `{applicationName}` and `{backgroundPermissionOptionLabel}` (the OS label such
 * as "Allow all the time") are substituted in any field. No-op on iOS, where the
 * system owns the always-authorization prompt. See `docs/platform-compliance.md`.
 */
/**
 * JWT / Bearer authorization for HTTP uploads.
 *
 * `accessToken` is attached as `Authorization: <scheme> <accessToken>`, where
 * the scheme is `strategy` (blank or `"JWT"` both mean `Bearer`). The refresh
 * fields describe how to renew an expired token; the **auto-refresh HTTP flow is
 * not yet implemented** (the decision layer that drives it is, and is unit-tested
 * — see the native `Authorization` helpers). Until then set a long-lived or
 * app-managed `accessToken`.
 */
export interface AuthorizationConfig {
  /** Auth scheme; blank or `"JWT"` → `Bearer`. */
  strategy?: string;
  accessToken?: string;
  refreshToken?: string;
  /** Endpoint that issues a new access token. */
  refreshUrl?: string;
  /**
   * POST body for the refresh request. `{accessToken}` / `{refreshToken}` in any
   * string value are substituted with the current tokens.
   */
  refreshPayload?: { [key: string]: unknown };
  refreshHeaders?: Record<string, string>;
  /** Access-token expiry as a Unix timestamp (seconds). -1 = unknown. */
  expires?: number;
}

export interface BackgroundPermissionRationale {
  title?: string;
  message?: string;
  /** Positive button; defaults to the OS "Allow all the time" label. */
  positiveAction?: string;
  negativeAction?: string;
}

export interface Config {
  // --- Geolocation -------------------------------------------------------
  desiredAccuracy?: DesiredAccuracy;
  /**
   * Minimum metres between reported locations while moving.
   * The effective filter is scaled by speed when elasticityMultiplier > 0.
   */
  distanceFilter?: number;
  /**
   * Scales distanceFilter with speed so sampling is proportional to movement
   * rather than to time. 0 disables. 1 is a sane default. See
   * MotionStateMachine.elasticDistanceFilter for the exact curve.
   */
  elasticityMultiplier?: number;
  /**
   * Odometer guard, in m/s. A location segment whose implied speed
   * (distance / elapsed time) exceeds this is treated as a GPS jump — a stale
   * or cached fix teleporting the position — and excluded from the odometer,
   * which otherwise inflates badly right after start(). 0 disables. Default 300
   * (~1080 km/h: faster than any ground or air travel, so only true jumps hit it).
   */
  speedJumpFilter?: number;
  /**
   * Accuracy threshold, in metres, for the odometer specifically. A fix worse
   * than this does not contribute to the odometer, even if it is accurate
   * enough to record (locationAccuracyFilter). 0 disables the extra gate.
   */
  desiredOdometerAccuracy?: number;
  /**
   * Record a fix even when its coordinates are identical to the previous one.
   * Default false: duplicates are dropped from the recorded track (stop
   * detection still sees them).
   */
  allowIdenticalLocations?: boolean;
  /** Hard ceiling on reported accuracy; worse fixes are discarded. metres. */
  locationAccuracyFilter?: number;
  /**
   * Default timeout for `getCurrentPosition()` when the call omits one, in ms.
   * Default 30000.
   */
  locationTimeout?: number;
  /**
   * Explicit location-request interval in ms. 0 (default) derives it from
   * `desiredAccuracy`. On iOS this only feeds the state machine's tick cadence
   * (CoreLocation updates are distance-driven).
   */
  locationUpdateInterval?: number;
  /**
   * Android only. Fastest rate the OS may deliver fixes, in ms. 0 (default)
   * uses half of `locationUpdateInterval`. Maps to
   * `LocationRequest.setMinUpdateIntervalMillis`.
   */
  fastestLocationUpdateInterval?: number;
  /**
   * Android only. Fire a geofence immediately if the device is already inside
   * it when it is registered. Default true. Maps to
   * `GeofencingRequest.setInitialTrigger`.
   */
  geofenceInitialTriggerEntry?: boolean;
  /** Fall back to a timed interval when distance-based updates go quiet. ms. */
  heartbeatInterval?: number;

  // --- Motion / stop detection -------------------------------------------
  /**
   * Whether tracking starts in the moving state (`true`, default) or takes a
   * first fix and arms the stationary geofence immediately (`false`). With
   * `false`, no continuous streaming happens until the device actually moves.
   */
  isMoving?: boolean;
  /**
   * Debounce, in milliseconds, before an automatic wake trigger (geofence exit
   * or moving activity) engages the moving state. A trigger that does not
   * persist for this long — e.g. a confident `still` activity arrives first — is
   * cancelled. 0 (default) engages immediately. Serviced on the internal tick,
   * so the effective resolution is coarse (seconds), not millisecond-exact.
   */
  motionTriggerDelay?: number;
  /**
   * Radius of the stationary geofence, in metres. Smaller reacts faster but
   * false-triggers on GPS jitter. Below 100m is unreliable on both platforms.
   */
  stationaryRadius?: number;
  /** Minutes of sub-threshold speed before transitioning to stationary. */
  stopTimeout?: number;
  /** Minutes to wait after a stationary-exit before trusting it. 0 = instant. */
  stopDetectionDelay?: number;
  /** m/s below which the device is considered not moving. */
  stopSpeedThreshold?: number;
  /**
   * Stop the whole tracking session when the device becomes stationary, instead
   * of parking on a geofence and waiting to resume. Default false. Fires an
   * `enabledchange` (enabled=false).
   */
  stopOnStationary?: boolean;
  /**
   * Stop the whole tracking session this many minutes after it started. 0 = off.
   * The elapsed clock is in-memory, so it restarts if the process is relaunched.
   */
  stopAfterElapsedMinutes?: number;
  /** Skip the state machine entirely: track continuously. Costs battery. */
  disableStopDetection?: boolean;
  /** Turn off activity recognition; rely on the stationary geofence alone. */
  disableMotionActivityUpdates?: boolean;
  /** 0-100. Activity transitions below this are ignored. */
  minimumActivityConfidence?: number;
  /**
   * Which detected activities may wake tracking from stationary, e.g.
   * ["walking", "running", "on_bicycle", "in_vehicle"]. Empty = any moving
   * activity wakes it (the default).
   */
  triggerActivities?: string[];

  // --- Persistence --------------------------------------------------------
  /** Keep records this many days. 0 = forever (bounded by maxRecordsToPersist). */
  maxDaysToPersist?: number;
  /** Hard cap on queue size. Oldest records are evicted first. -1 = unlimited. */
  maxRecordsToPersist?: number;

  // --- HTTP ---------------------------------------------------------------
  url?: string;
  method?: HttpMethod;
  headers?: Record<string, string>;
  /** Merged into the request body alongside the location payload. */
  params?: Record<string, unknown>;
  /** Upload each location as it is recorded. */
  autoSync?: boolean;
  /** Buffer this many records before uploading. 1 = upload immediately. */
  autoSyncThreshold?: number;
  /** Send an array of locations in one request instead of one per request. */
  batchSync?: boolean;
  maxBatchSize?: number;
  /** Root key for the location payload. Defaults to "location". */
  httpRootProperty?: string;
  /** HTTP status codes treated as permanent failures (record is dropped). */
  httpDropStatuses?: number[];
  /** Per-request upload timeout in ms. 0 (default) keeps the built-in default. */
  httpTimeout?: number;
  /**
   * Only upload over WiFi / unmetered networks. Default false. On Android this
   * is a WorkManager UNMETERED constraint; on iOS, per-request
   * `allowsCellularAccess`.
   */
  disableAutoSyncOnCellular?: boolean;
  /**
   * Which recorded rows are written to SQLite: 2 = ALL (default), 1 = location
   * rows only (location/motionchange/activitychange), 0 = geofence rows only,
   * -1 = none. Events still fire regardless; this only controls persistence.
   */
  persistMode?: number;
  /**
   * Reshape each location in the **HTTP request body** with a `{token}`
   * template, e.g. `'{"lat":{coords.latitude},"lng":{coords.longitude}}'`.
   * Tokens are dotted paths into the location payload (`coords.latitude`,
   * `activity.type`, `timestamp`, `uuid`, `odometer`, `isMoving`, …); an unknown
   * path substitutes `null`. The substituted string must parse as JSON, or the
   * record falls back to the canonical shape. Applies to the wire body only —
   * the persisted row and the `location` event stay canonical. Empty = off.
   */
  locationTemplate?: string;
  /** As {@link locationTemplate}, but for rows whose `event` is `geofence`. */
  geofenceTemplate?: string;
  /**
   * JWT / Bearer authorization for HTTP uploads. The access token is attached as
   * an `Authorization` header on every upload (an explicit `headers` entry wins
   * if it also sets `Authorization`). Auto-refresh (expiry/401-driven) is not yet
   * wired — see {@link AuthorizationConfig}.
   */
  authorization?: AuthorizationConfig;
  /**
   * Constant metadata merged into every location's `extras` (per-record extras
   * win on key conflicts). Appears in emitted and uploaded payloads.
   */
  extras?: { [key: string]: unknown };
  /**
   * Add a `timestampMeta` block ({ time, systemTime } in ms) to every location
   * payload. Default false.
   */
  enableTimestampMeta?: boolean;
  /**
   * Accepted for config compatibility but inert: this library never persists a
   * `providerchange` record (it only emits the event), so there is nothing to
   * disable.
   */
  disableProviderChangeRecord?: boolean;

  // --- Application / lifecycle -------------------------------------------
  /** Stop tracking when the app is terminated. */
  stopOnTerminate?: boolean;
  /** Resume tracking after device reboot. Android only. */
  startOnBoot?: boolean;
  /** Dispatch events to a headless JS task while the app is backgrounded. */
  enableHeadless?: boolean;

  // --- Android ------------------------------------------------------------
  notification?: NotificationConfig;
  /** Android 10+ activity-recognition interval, ms. */
  activityRecognitionInterval?: number;
  /**
   * Android only. Which location provider backs continuous updates and single
   * fixes. `'auto'` (default) uses Google Play Services' FusedLocationProvider
   * when available and falls back to the framework `LocationManager`; `'gms'`
   * forces Play Services (errors if absent); `'android'` forces the framework
   * provider, so tracking runs on a GMS-free device. Activity recognition is
   * Play-Services-only regardless, so `'android'` relies on the stationary
   * geofence alone to wake. No-op on iOS.
   */
  locationProvider?: LocationProvider;
  /**
   * Prominent disclosure shown before the background-location prompt (a Play
   * requirement). Android only. See {@link BackgroundPermissionRationale}.
   */
  backgroundPermissionRationale?: BackgroundPermissionRationale;

  // --- iOS ----------------------------------------------------------------
  /** Hint to CoreLocation about the kind of movement to expect. */
  activityType?: MotionActivityType;
  /**
   * Let CoreLocation pause updates on its own. We default to false because the
   * state machine does this better and iOS gives no resume signal.
   */
  pausesLocationUpdatesAutomatically?: boolean;
  /**
   * iOS only. Show the blue background-location status bar indicator while the
   * app is tracking in the background. Default false.
   */
  showsBackgroundLocationIndicator?: boolean;
  /** Purpose key from Info.plist for a temporary full-accuracy request. */
  locationAuthorizationRequest?: 'Always' | 'WhenInUse' | 'Any';

  // --- Debug --------------------------------------------------------------
  /** Audible/visual cues on state transitions. Never ship this enabled. */
  debug?: boolean;
  logLevel?: LogLevel;
  /** Discard persisted config and apply this one verbatim. */
  reset?: boolean;
}

export interface CurrentPositionRequest {
  /** Stop waiting after this many milliseconds. */
  timeout?: number;
  /** Accept a cached fix younger than this, in ms. */
  maximumAge?: number;
  /** Desired accuracy in metres; resolves early once met. */
  desiredAccuracy?: number;
  /** Number of fixes to average before resolving. */
  samples?: number;
  /** Write the resulting fix to the persistence queue. */
  persist?: boolean;
  extras?: Record<string, unknown>;
}

export interface WatchPositionRequest {
  /** ms between fixes. */
  interval?: number;
  desiredAccuracy?: number;
  persist?: boolean;
  extras?: Record<string, unknown>;
}

export interface SQLQuery {
  /** Records newer than this (ms epoch or ISO string). */
  start?: number | string;
  end?: number | string;
  limit?: number;
  order?: 'ASC' | 'DESC';
}

export interface Subscription {
  remove(): void;
}
