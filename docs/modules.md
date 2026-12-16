# Module and function reference

> **English** and [Tiếng Việt](modules.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

Every module, what it owns, and what it exposes. Items marked **unimplemented** are stubs
with a `TODO(topic):` marker at the call site.

---

## TypeScript

### `src/types.ts`

Type surface only; no runtime behaviour beyond const-object enums.

**Enums** (`as const` objects, usable as values): `DesiredAccuracy`, `LogLevel`,
`AuthorizationStatus`, `AccuracyAuthorization`, `ActivityType`, `MotionActivityType`,
`TrackingMode`, `GeofenceAction`, `HttpMethod`, `Permission`, `MotionState`,
`LocationError`.

**Data shapes**: `Coords`, `MotionActivity`, `BatteryState`, `Location`, `Geofence`,
`ProviderState`, `State`, `NotificationConfig`, `Config`, `CurrentPositionRequest`,
`WatchPositionRequest`, `SQLQuery`, `Subscription`.

**Event payloads**: `MotionChangeEvent`, `ActivityChangeEvent`, `GeofenceEvent`,
`GeofencesChangeEvent`, `HttpEvent`, `ProviderChangeEvent`, `ConnectivityChangeEvent`,
`PowerSaveChangeEvent`, `EnabledChangeEvent`, `LocationErrorEvent`, and the
`BackgroundGeolocationEvents` map that types `addListener`.

### `src/BackgroundGeolocationModule.ts`

`requireNativeModule<...>('BackgroundGeolocation')`, declared as a `NativeModule` subclass
parameterised by the event map. That parameterisation is what makes `addListener('location', cb)`
type-check its callback.

### `src/index.ts`: the public facade

| Group | Functions |
|---|---|
| Lifecycle | `ready(config)`, `setConfig(config)`, `reset(config?)`, `getState()`, `start()`, `stop()`, `startGeofences()` |
| Motion | `changePace(isMoving)` |
| Simulation | `startSimulation(route, options?)`, `stopSimulation()`, `parseGpx(xml)`, `SIMULATION_SPEED_PRESETS` |
| Geolocation | `getCurrentPosition(options?)`, `watchPosition(cb, options?)` |
| Odometer | `getOdometer()`, `setOdometer(value)`, `resetOdometer()` |
| Geofencing | `addGeofence(g)`, `addGeofences(gs)`, `removeGeofence(id)`, `removeGeofences(ids?)`, `getGeofences()`, `getGeofence(id)`, `geofenceExists(id)` |
| Persistence | `getLocations(query?)`, `getCount()`, `insertLocation(partial)`, `destroyLocation(uuid)`, `destroyLocations()`, `sync()` |
| Permissions / device | `requestPermission(permission?)`, `requestTemporaryFullAccuracy(purpose)`, `getProviderState()`, `isPowerSaveMode()`, `isIgnoringBatteryOptimizations()`, `isAutoStartEnabled()`, `requestIgnoreBatteryOptimizations()`, `openSettings(target?)` |
| Events | `onLocation(success, failure?)`, `onMotionChange`, `onActivityChange`, `onProviderChange`, `onGeofence`, `onGeofencesChange`, `onHttp`, `onConnectivityChange`, `onPowerSaveChange`, `onEnabledChange` |
| Headless | `registerHeadlessTask(task)` |

Behaviour worth knowing:

- `ready()` is idempotent and safe on every launch, including a launch triggered by a
  background event. Config persists natively; pass `reset: true` to discard it.
- `normalizeConfig()` throws on a negative `distanceFilter` and on a non-absolute `url`,
  and warns on `stationaryRadius < 25`.
- `watchPosition()` registers the listener *before* calling native, so no fix is missed
  between the two, and tears it down if the native call rejects.
- `onLocation(success, failure)` subscribes to both `location` and `locationerror` and
  returns a single `Subscription` removing both.
- `registerHeadlessTask()` wraps the task so `finishHeadlessTask(taskId)` runs in a
  `finally`. A throwing task still releases the native task slot. No-op on iOS.
- `startSimulation(route, options?)` is a **testing aid**: it starts tracking and replays
  `route` (2+ `{latitude, longitude}` points) as synthetic fixes through the real pipeline:
  the motion machine, odometer, elastic filter, SQLite persistence and HTTP sync all run
  as for real GPS, so a route can be exercised without moving. `options`: `speed` (m/s,
  default 8), `interval` (ms between fixes, default 1000), `loop` (default false),
  `accuracy` (m, default 5). For a travel mode, pass `speed` from `SIMULATION_SPEED_PRESETS`
  (walk / run / cycle / motorbike / car / horse), so the same route replays at any pace. To
  replay a recorded track at its own varying pace instead of a constant speed, set
  `useRecordedTime: true`. It takes effect only when every point carries a `timestamp` (e.g.
  `parseGpx` output from a GPX with `<time>` tags) and otherwise falls back to `speed`;
  `timeScale` (default 1) plays it faster (e.g. 10 = ten times real time). Every emitted
  `Location` and every persisted/synced row carries
  `mock: true`, so simulated data is distinguishable from real. It does **not** exercise the
  platform GPS, the motion/activity sensors, geofence wake or Doze survival (those need a
  real device moving), and any geofences keep monitoring the device's *actual* position, not
  the route. Needs location permission (it runs the full foreground service). `stopSimulation()`
  ends the replay and the tracking session. Both platforms; see `RouteSimulator` /
  `SimulatedLocationDriver` and the pure, unit-tested `SimulatedTrack` geometry.
- `parseGpx(xml)` is a dependency-free helper that turns a GPX document into a
  `SimulationPoint[]` for `startSimulation`, so a user can bring their own recorded track
  instead of the library bundling routes. Prefers `<trkpt>`, then `<rtept>`, then `<wpt>`, in
  document order. The caller reads the file itself (picker, asset, fetch); the library owns no
  file I/O. See the food-delivery example's "Load a GPX file" action.

---

## Android

### `BackgroundGeolocationModule.kt`

Expo DSL façade. `Name("BackgroundGeolocation")`, `Events(...)` for 11 events,
`AsyncFunction` per public method, `OnCreate`/`OnDestroy` attaching and detaching
`TrackingController.eventSink`.

The only non-trivial logic is `requestPermission()`, which sequences Android's two-step
flow: foreground location first, then (on API 29+ and only if foreground was granted)
`ACCESS_BACKGROUND_LOCATION` in a separate prompt, resolving with the combined result.
Asking for both at once gets the background one silently dropped.

### `TrackingController.kt`: orchestrator (`object`)

| Member | Purpose |
|---|---|
| `eventSink` | Nullable JS sink. Null on the wake path |
| `initialize(context)` / `requireInit(context)` | Idempotent setup; restores motion state and odometer; calls `store.releaseAll()` |
| `applyConfig(patch)` / `resetConfig(patch)` / `currentConfig()` | Config merge and persistence |
| `start(trackingMode)` / `stop()` | Session lifecycle; starts/stops the service, activity updates and the ticker |
| `changePace(isMoving)` | Manual state override |
| `onStationaryExit()` | Called by `TransitionReceiver`; may start the service if the process was just created |
| `onUserGeofence(id, transition, location)` | Persists a geofence-tagged record and emits `geofence` |
| `state()` | The `State` map returned to JS |
| `odometer()` / `setOdometer(value)` | Odometer access |
| `requestSingleFix(timeout, persist, cb)` | One-shot fix for `getCurrentPosition` |
| `providerState()` | Permission + provider snapshot |
| `apply(effects)` | Executes `MotionStateMachine.Effect`s (the heart of the class) |
| `emit(event, payload)` | Sink if present, else `HeadlessDispatcher` when `enableHeadless` |

Implements `LocationEngine.Listener`: `onLocation`, `onLocationError`, `onActivity`.

A 30-second `Handler` ticker drives `machine.onTick()` so stop detection fires when fixes
stop arriving entirely, the normal case for a device that goes still indoors.

### `MotionStateMachine.kt`: the core

Pure: no Android APIs, injectable `clock`. See `state-machine.md`.

| Member | Purpose |
|---|---|
| `State` | `STOPPED`, `MOVING`, `STATIONARY` |
| `Effect` | Sealed interface; the 7 effects listed in `architecture.md` |
| `Fix` | Platform-agnostic observation |
| `start()` / `stop()` / `changePace(isMoving)` | Transitions |
| `onLocation(fix)` | Accuracy gate, odometer, stop detection, elasticity re-arm |
| `onStationaryExit(fix?)` | Geofence-exit handling with `stopDetectionDelay` |
| `onActivityChange(type, confidence)` | Fast wake from stationary |
| `onTick()` | Timer-driven stop detection |
| `effectiveDistanceFilter(speed?)` | The elasticity curve. Public for testing |
| `restore(state, odometer)` / `setOdometer(value)` | State rehydration |

### `TrackingService.kt`: foreground service

`foregroundServiceType="location"`, `START_STICKY`, `stopWithTask="false"`.

- `start(context)` / `stop(context)` / `updateNotification(context, isMoving)`
- `ACTION_STOP` from the notification action stops tracking
- `onTaskRemoved` honours `stopOnTerminate`
- `startForegroundCompat` catches `ForegroundServiceStartNotAllowedException` (API 31+) and
  `SecurityException` (missing `FOREGROUND_SERVICE_LOCATION` on API 34+) and emits
  `locationerror` instead of dying silently
- `resolveSmallIcon` falls back to the app icon when the configured drawable name does not
  resolve. A missing icon resource throws at post time and would take tracking down

### `LocationEngine.kt`

Wrapper over `FusedLocationProviderClient` and activity-transition updates.

`startUpdates(config, distanceFilter, intervalMs)`, `stopUpdates()`,
`requestSingleFix(config, timeoutMs, cb)`, `startActivityUpdates(config)`,
`stopActivityUpdates()`, plus `hasForegroundPermission`, `hasBackgroundPermission`,
`providersEnabled`.

`setMinUpdateIntervalMillis(interval / 2)` is set deliberately: without it the fused
provider delivers other apps' fixes at their rate.

**Unimplemented**: `requestSingleFixLegacy`, the `LocationManager` path for devices
without Play Services. `TODO(gms-free)`.

While a route replay is armed (`armSimulation(spec)` / `disarmSimulation()`, driven by
`startSimulation`), `startUpdates`/`stopUpdates` drive a `RouteSimulator` instead of the
hardware, so simulated fixes take the identical `onLocation` path. `isSimulating` lets the
controller tag those fixes.

### `RouteSimulator.kt` / `SimulatedTrack.kt`: route replay (testing aid)

`RouteSimulator` emits synthetic `Location` fixes on a `Handler` timer along a route, at a
set speed/cadence, optionally looping; `SimulatedTrack` is the pure, JVM-unit-tested
geometry (cumulative segment lengths, interpolation, bearing) behind it. Twins of the iOS
`SimulatedLocationDriver` / `SimulatedTrack.swift`.

### `GeofenceEngine.kt`

Two uses kept separate: the internal stationary fence (`STATIONARY_ID`, exit-only) and
user geofences.

`setStationaryGeofence(lat, lon, radius)`, `clearStationaryGeofence()`,
`syncUserGeofences(records)`, `removeUserGeofences(ids)`, `removeAll()`.

**Unimplemented**: paging past `MAX_OS_GEOFENCES` (100). `TODO(paging)`.

### `LocationStore.kt`: SQLite

Two tables: `locations` (with a `locked` column for claim semantics) and `geofences`.

Locations: `insert`, `count`, `query(start, end, limit, descending)`, `claimBatch(limit)`,
`release(uuids)`, `releaseAll()`, `delete(uuids)`, `deleteAll()`, `prune(config)`.
Geofences: `upsertGeofences`, `geofences()`, `geofence(id)`, `removeGeofences(ids)`.

`prune` enforces `maxDaysToPersist` and `maxRecordsToPersist`; call it after every insert.

### `SyncWorker.kt`

`CoroutineWorker` enqueued as unique work with `APPEND_OR_REPLACE` and a
`NetworkType.CONNECTED` constraint. Loops `claimBatch` → POST → delete/release until the
queue drains, returning `Result.retry()` on transient failure so WorkManager backs off.
`MAX_SINGLE_UPLOADS_PER_RUN` bounds one run when `batchSync` is off.

### `TransitionReceiver.kt`

One receiver for geofence and activity transitions; the wake path. Dispatches the
stationary fence to `onStationaryExit()` and everything else to `onUserGeofence()`.

For activity transitions it takes only the last `ACTIVITY_TRANSITION_ENTER` event and
reports confidence 100, because the transition API carries no confidence value. A fired
transition *is* the system's high-confidence signal, and an EXIT-from-STILL plus an
ENTER-to-WALKING arrive together and would otherwise double-fire.

### `BootReceiver.kt`

`BOOT_COMPLETED`, `QUICKBOOT_POWERON`, `MY_PACKAGE_REPLACED`. Honours `startOnBoot`. If
`ACCESS_BACKGROUND_LOCATION` is absent it restores geofence monitoring only and leaves
full tracking for the next app launch, because a boot receiver runs in the background.

### `HeadlessDispatcher.kt`: **implemented, device-unverified**

`dispatch(context, event, payload)` boots the app's React runtime with no Activity through
expo-modules-core's `AppLoaderProvider` (the `react-native-headless` loader) and starts a JS
task via React Native's public `HeadlessJsTaskContext`, with no reflection. `finishTask(taskId)`
releases the native slot even when the task throws (JS calls it from a `finally`), and the
runtime is torn down once idle. Records are persisted before any of this, so no data is lost
whether or not a task is registered. Both hazards are settled: a null loader degrades to a log,
and `invalidateApp` only destroys the host when no Activity has taken it over. `TODO(headless-verify)`
marks the remaining work, a run on a device: it compiles but has not been exercised on hardware.

### `Config.kt` / `Serialization.kt`

`Config` is a data class with `toJson`/`fromJson`/`merge`, persisted as one JSON blob, plus
`Context` extension properties for `isEnabled`, `trackingMode`, `motionState`, `odometer`.

`Serialization` converts between Android types, JSON and the plain `Map`s Expo marshals,
and wraps `Location.distanceBetween`.

---

## iOS

### `BackgroundGeolocationModule.swift`

Mirror of the Kotlin façade. One behavioural difference: `requestPermission` resolves with
the *current* authorization rather than waiting on the delegate callback, because iOS does
not re-prompt once the user has answered and waiting would deadlock. Apps observe the
transition via `providerchange`.

### `TrackingController.swift`: orchestrator (`shared`)

Same surface as the Kotlin controller, plus:

- `initializeIfNeeded()` enables battery monitoring and, when `Config.isEnabled` and the
  restored state is not `.stopped`, calls `resumeAfterRelaunch()`
- `resumeAfterRelaunch()` restarts the right mechanism for the restored state. This is
  what makes a CoreLocation background relaunch useful
- `handleUserGeofence(id, action)` takes a single fix to attach to the geofence event,
  because region callbacks carry no location
- `syncNow(completion:)` wraps `SyncService`

Implements `LocationEngine.Listener`: `onLocation`, `onLocationError`, `onActivity`,
`onRegionExit`, `onRegionEnter`, `onAuthorizationChange`.

### `MotionStateMachine.swift`

Twin of the Kotlin file. Same states, effects, methods and curve. **Change both together.**

`Fix.init(from: CLLocation)` normalises CoreLocation's `-1` sentinels for speed, course and
vertical accuracy to `nil`; passing them through would read as reverse motion.

### `LocationEngine.swift`

One `CLLocationManager` for everything: several instances in one process share
authorization and fight over `allowsBackgroundLocationUpdates`.

`startUpdates(config, distanceFilter)`, `stopUpdates()`,
`startSignificantChangeMonitoring()`, `stopSignificantChangeMonitoring()`,
`requestSingleFix(timeout, completion)`, `startActivityUpdates(config)`,
`stopActivityUpdates()`, `requestAuthorization(always:)`,
`requestTemporaryFullAccuracy(purposeKey:completion:)`.

Two guards worth keeping: `allowsBackgroundLocationUpdates` is only set when `Always` is
granted *and* `Bundle.backgroundModesIncludeLocation` is true (setting it without the
background mode raises), and it is cleared on `stopUpdates()` so iOS stops reserving
background execution and showing the indicator.

`requestAuthorization(always:)` deliberately does not jump straight to `Always` from
`notDetermined` without context: the WhenInUse→Always upgrade prompt can be presented
only once per install.

### `SimulatedLocationDriver.swift` / `SimulatedTrack.swift`: route replay (testing aid)

`SimulatedLocationDriver` is a `LocationDriver` that emits synthetic `CLLocation` fixes on a
`Timer` along a route (speed/cadence/loop); `startSimulation` swaps it in for the real
driver, so fixes take the same `ingest` path. `SimulatedTrack` is the pure geometry, twin of
`SimulatedTrack.kt`. The controller tags these fixes via `isSimulating`
(`locationDriver is SimulatedLocationDriver`).

### `GeofenceEngine.swift`

`setStationaryRegion`, `clearStationaryRegion`, `sync(records)`, `remove(identifiers:)`,
`removeAll()`. Radii are clamped to `maximumRegionMonitoringDistance` so the reported
config stays honest.

**Unimplemented**: paging past 20 regions; over-limit geofences are logged and inactive.
`TODO(paging)`.

### `LocationStore.swift`

Raw `sqlite3`, opened with `SQLITE_OPEN_FULLMUTEX`, all access serialised on one
`DispatchQueue`. Same table shape and claim semantics as Android.

### `SyncService.swift`

`URLSession` upload wrapped in a `beginBackgroundTask` assertion (~30s), recursing through
batches. Failures are not retried on a timer; the next recorded location triggers the next
attempt.

**Deferred**: `URLSessionConfiguration.background` for backlogs that must survive
suspension. `TODO(background-session)`.

### `BackgroundGeolocationAppDelegate.swift`

`ExpoAppDelegateSubscriber` registered via `expo-module.config.json`. On
`didFinishLaunchingWithOptions`, if `launchOptions[.location]` is present (meaning the app
was launched *because of* a location event) or `Config.isEnabled`, it spins the controller
up immediately rather than waiting for the JS bundle. Without this, a background relaunch
can lose the event that caused it.

### `Config.swift` / `Serialization.swift`

`Config` is `Codable`, persisted to UserDefaults, with `merged(with:)` for partial patches
and static accessors for `isEnabled`, `trackingMode`, `motionState`, `odometer`.
`AnyCodable` boxes `params` so arbitrary JSON round-trips.

---

## Config plugin (`plugin/src/`)

### `index.ts`

`createRunOncePlugin` composing the two platform plugins. Props:
`locationAlwaysAndWhenInUsePermission`, `locationWhenInUsePermission`, `motionPermission`,
`temporaryFullAccuracyPurposeKey`, `temporaryFullAccuracyPermission`,
`enableBackgroundLocation`, `enableActivityRecognition`, `enableStartOnBoot`.

### `withIos.ts`

Adds `location` and `fetch` to `UIBackgroundModes` and writes the usage-description keys.
Two are load-bearing: without `UIBackgroundModes: location`,
`allowsBackgroundLocationUpdates` raises at runtime; without
`NSLocationAlwaysAndWhenInUseUsageDescription`, iOS silently refuses to show the Always
prompt and authorization never upgrades past WhenInUse.

### `withAndroid.ts`

Declares the permission set and surfaces `TrackingService` in the app manifest.
Opted-out permissions are emitted with `tools:node="remove"`, because a permission a
dependency declares cannot otherwise be un-declared.

---

## Test seams

| Seam | How |
|---|---|
| `MotionStateMachine` | Inject `clock`; assert on returned `Effect`s. No device |
| `Config` merge | `merge`/`merged(with:)` round-trip |
| `LocationStore` claim semantics | Claim, kill, `releaseAll`, re-claim |
| `Serialization` | Record → map → JSON round-trip |
| TypeScript facade | `normalizeConfig` throw/warn cases |
