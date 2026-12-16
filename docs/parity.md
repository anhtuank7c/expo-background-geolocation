# Feature parity

> **English** and [Tiếng Việt](parity.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

Every config option advertised by the commercial SDK this project replaces, with a verdict.
Extracted from its own `Config.d.ts` (v5.9.1, 81 options), not from marketing copy.

| Legend | Meaning |
|---|---|
| Done | implemented in this repo |
| Quick win | open API available, a few lines: batch these |
| Needs work | open API available, real work |
| Excluded | deliberately **not** implementing: rationale below |
| N/A | vendor-specific, not applicable |

**Totals: Done 44, Quick win 0, Needs work 4, Excluded 11, N/A 22 (notification sub-keys, deprecated aliases, vendor)**

Nothing in the Quick-win or Needs-work rows needs a proprietary binary. What the commercial SDK actually sells is a
decade of device-level tuning, not an algorithm.

---

## Positioning vs. `expo-location/next`

The tables in this document are about the **commercial** SDK this project replaces. But since
Expo SDK 58 there is a second, closer question every adopter asks first: *why not just use
Expo's own new module, `expo-location/next`?* The honest answer is that the two sit at
different levels of the stack.

`expo-location/next` (**beta** as of SDK 58, Expo's own docs warn "the API might change
between SDK versions") is a **modern platform binding**: read a fix once (`getPosition`), watch
while the app is open (`watchPosition`), receive fixes in the background through an
`expo-task-manager` task (`defineLocationTask` + `LocationUpdatesHandle`), an Android
foreground-service helper (`ensureBackgroundSessionStarted`), a pluggable Android provider
(`LocationProvider.Gms()` / `.Android()` / `.Fallback()`), plus geocoding. It carries **no
tracking policy of its own**: battery behaviour comes from coarse `LocationProfile` presets
(`DEFAULT`, `FITNESS`, `LOW_POWER`, `AUTOMOTIVE_NAVIGATION`, ...), not a motion model.

This library is a **tracking product** built on the same class of platform APIs: a motion
state machine with stop detection, an odometer, a durable SQLite queue that survives a JS-less
wake, HTTP sync, and geofencing (incl. paging). None of those have a counterpart in
`expo-location/next`.

| Concern | `expo-location/next` | this library |
|---|---|---|
| One-shot / foreground watch | Yes, `getPosition` / `watchPosition` | Yes |
| Background delivery | Yes, task + (Android) foreground session | Yes |
| Motion stop-detection + odometer | No (offers power *profiles* instead) | Yes |
| Geofencing / infinite paging | No | Yes (device-unverified) |
| Durable on-device queue + HTTP sync | No (you persist yourself) | Yes (sync server-unexercised) |
| Activity recognition + rich event set | No | Yes |
| Android provider choice (incl. no Play Services) | Yes, `LocationProvider` | Yes, `locationProvider` (framework path device-unverified) |
| iOS continuous path | `CLLocationUpdate.liveUpdates` (17+) | `CLLocationManager` (16.x) → liveUpdates (17+, unverified) |
| Reverse-geocode / geocode | Yes | No |
| Maintenance | Expo core, broadly exercised | pre-1.0, mostly device-unverified (see CLAUDE.md status table) |

> **Two of this library's roadmap items are already shipping in the platform.**
> `expo-location/next` is built on `CLLocationUpdate.liveUpdates` (this library's iOS roadmap
> **#1**) and ships a Play-Services-free Android `LocationProvider` (roadmap **#5**, "deferred").
> That is independent confirmation that both directions are right, and a maintained reference
> implementation to read rather than invent. It does **not** make this library redundant:
> `liveUpdates` is the continuous-fix *mechanism*, not the stop-detection / geofence / queue /
> sync *policy layer* this project exists to provide. The clean long-term shape is this
> library's policy layer sitting on `liveUpdates` where available, exactly what the iOS tier
> note below describes.

> **Provider choice (roadmap #5): now implemented, matching `expo-location/next`.** The config
> option `locationProvider: 'auto' | 'gms' | 'android'` (Android only, default `'auto'`) selects
> the source of continuous updates and single fixes. `'auto'` uses Google Play Services'
> FusedLocationProvider when available and falls back to the framework `LocationManager`
> otherwise, the same default as `expo-location/next`'s `Fallback([Gms, Android])`; `'gms'`
> forces Play Services; `'android'` forces the framework provider so tracking runs on a GMS-free
> device. Like `expo-location/next`, `play-services-location` stays a normal `implementation`
> dependency, so the choice is **runtime**, not a GMS-free *binary*. The selection
> (`LocationProvider.choose`) is a pure, JVM-tested function; the framework `LocationManager` path
> compiles and unit-tests pass, but it is **device-unverified**. One honest limit: **activity
> recognition and geofencing remain Play-Services-only** (no framework equivalent), so on a truly
> GMS-free device the activity backstop and the geofence wake are unavailable: continuous
> delivery works, but stationary→moving wake degrades (`TODO(gms-free-geofence)`).

**Rule of thumb.** If an app needs *"where is the user now / stream while the app is open /
occasional background fixes,"* reach for `expo-location/next`: it is lighter and tracks the
platform. If it needs geofencing, an offline-durable queue, motion-aware battery savings, an
odometer, or server sync that survives process death, that is this library's job and
`expo-location/next` does not attempt it.

### Three-way: the commercial SDK vs. the platform vs. this project

Zooming out to all three options an adopter weighs (the commercial SDK this project
reimplements, Expo's own module, and this project), they are three different *kinds* of thing:

| | What it actually is |
|---|---|
| **Transistorsoft `react-native-background-geolocation`** | The **commercial category leader**: a paid, proprietary, battle-tested tracking SDK. The product this project reimplements. |
| **`expo-location/next`** | Expo's **free, modern platform binding** (beta). A thin, correct wrapper over CoreLocation / FusedLocation. Not a tracking product. |
| **this project** | A **free, MIT, from-scratch reimplementation** of the commercial category (same feature scope, no proprietary binary), but pre-1.0 and mostly device-unverified. |

| Dimension | Transistorsoft RNBG | `expo-location/next` | this project |
|---|---|---|---|
| Cost | **Paid**: license for release builds on **both** platforms (free debug + 30-day trial) | Free (part of `expo-location`) | Free (MIT) |
| Source | Proprietary: closed native binary | Open (Expo core) | Open (MIT) |
| Stack level | Full tracking product | Platform binding | Full tracking product |
| Motion stop-detection + odometer | Yes (its core selling point) | No (coarse power *profiles*) | Yes (unverified on iOS) |
| Geofencing + infinite paging | Yes (the main reason people pay) | No | Yes (device-unverified) |
| Durable SQLite queue + HTTP sync | Yes | No (you persist yourself) | Yes (sync server-unexercised) |
| Activity recognition | Yes | No | Yes |
| OS-terminate / boot recovery | Yes (a hard-won strength) | Yes (task-based relaunch) | Partial, scaffolded (device-unverified): Android boot (`startOnBoot`) + memory-kill (`START_STICKY`) built; iOS relaunch wired on all tiers (Legacy + 17/18 `liveUpdates` rebuild incl. `CLServiceSession`) |
| Survives **user** force-quit | Yes | No | No, **out of scope** (deliberate; iOS would need a `CLLocationPushServiceExtension` + server) |
| iOS native strategy | proprietary, tuned over a decade | `CLLocationUpdate.liveUpdates` (17+) | tiered → `liveUpdates` (17+, unverified) |
| Maturity | years in production, OEM-battle-tested, paid support | beta, Expo-maintained | pre-1.0, mostly device-unverified (iOS never on a physical iPhone) |

**What actually separates them.** RNBG's moat is not the algorithm: it is a decade of
device-level tuning, OEM battle-testing, terminate/boot survival, and paid support (exactly the
"decade of device-level tuning, not an algorithm" this document opens with). `expo-location/next`
is the opposite philosophy: do less, but do it platform-correctly and for free, leaving the
tracking policy to you, and it already ships two items from this project's roadmap (`liveUpdates`
#1, GMS-free provider #5), which is why this project cites it as validation, not competition. This
project sits between them: RNBG's feature scope, open and free, on the same open platform APIs
`expo-location/next` uses, but unproven on hardware, iOS especially.

**Who should pick what.**
- **Ship a product now, tracking must not fail across cheap/Chinese OEMs, budget for a license →
  RNBG.** It is the safe choice precisely because of the tuning and support you pay for.
- **Need "where is the user now / stream while open / occasional background fixes," want free +
  Expo-native + maintained, willing to write your own persistence and policy →
  `expo-location/next`.**
- **Want RNBG's feature set, open-source and free, and willing to drive device verification
  yourself (or wait for it) → this project**. Eyes open that it is pre-1.0 and the reliability
  RNBG sells is not proven here yet.

Blunt version: RNBG is the product, `expo-location/next` is the platform, and this project is the
open reimplementation betting the platform has caught up enough to make the proprietary binary
unnecessary, a bet that is *plausible* but **not yet proven on devices**.

---

## Geolocation

| Option | Status | Notes |
|---|---|---|
| `desiredAccuracy` | Done | Mapped to `Priority` / `kCLLocationAccuracy*` |
| `distanceFilter` | Done | |
| `stationaryRadius` | Done | Warn below 25m; clamped to `maximumRegionMonitoringDistance` on iOS |
| `locationTimeout` | Done | Default timeout for `getCurrentPosition()` when the call omits one (ms). The default is resolved in the controller, not the façade. Both platforms |
| `disableElasticity` | Done | `elasticityMultiplier: 0` |
| `elasticityMultiplier` | Done | See `state-machine.md` for the curve |
| `desiredOdometerAccuracy` | Done | Odometer-only accuracy gate; a fix worse than this does not contribute to the odometer. 0 disables. Both platforms (twin) |
| `locationUpdateInterval` | Done | Explicit request interval (ms); 0 derives from `desiredAccuracy`. Resolved in the `locationIntervalMs` getter. Both platforms (iOS feeds the tick cadence only) |
| `fastestLocationUpdateInterval` | Done | Android only: `LocationRequest.setMinUpdateIntervalMillis`; 0 uses `interval / 2` |
| `deferTime` | Needs work | Android batched delivery via FusedLocationProvider |
| `allowIdenticalLocations` | Done | Default false drops a fix identical to the previous position from the record (stop detection still sees it). Both platforms (twin) |
| `speedJumpFilter` | Done | Odometer guard: excludes a segment whose implied speed (distance/elapsed) exceeds this m/s, so a stale/cached fix can't inflate the odometer. Default 300, 0 disables. Both platforms (twin) |
| `enableTimestampMeta` | Done | Adds a `timestampMeta` block ({ time, systemTime } in ms) to every location payload. In the serializer, so emitted + uploaded rows both carry it. Both platforms |
| `useSignificantChangesOnly` | Needs work | iOS; the SLC path exists but promoting it to a primary tracking mode is real work (a mode, not a flag) |
| `pausesLocationUpdatesAutomatically` | Done | Defaults false: the state machine does this better |
| `showsBackgroundLocationIndicator` | Done | iOS only: sets the `CLLocationManager` property on `startUpdates`. No-op on Android (no field) |
| `activityType` | Done | iOS `CLActivityType` hint (Legacy tier); maps to `CLLocationUpdate.LiveConfiguration` on the iOS 17+ tier |

> **iOS tiers (see `architecture.md` → "iOS: the platform now does part of our job").** iOS
> tracking tiers by version. On **16.4-16.x** everything above runs on `CLLocationManager` +
> `CLCircularRegion`, exactly as the table reads. On **iOS 17+** the continuous path is
> `CLLocationUpdate.liveUpdates` and regions are `CLMonitor`, which shifts a few semantics:
> the platform owns pause/resume (so `pausesLocationUpdatesAutomatically` and software
> stop-detection defer to it), `useSignificantChangesOnly` is a no-op backstop (liveUpdates
> relaunches the app itself), and the stationary `stationaryRadius` fence is replaced by the
> platform's own stationary detection. **This tier is written and compiles but is UNVERIFIED
> on device**: do not read its Done/Quick-win verdicts as device-confirmed on iOS 17+.
>
> Expo's own `expo-location/next` (SDK 58) is built on the same `liveUpdates` +
> `CLBackgroundActivitySession` stack, which confirms the tier, but it **discards**
> `CLLocationUpdate.isStationary` and leaves pause/resume entirely to the OS, because a thin
> binding has no state machine, odometer or `motionchange` to feed. Our `LiveUpdatesDriver`
> reads `isStationary` and routes it through `onPlatformStationary` so the demotion, the
> odometer segment and the wake audit row survive, the one place this tier deliberately does
> *more* than `expo-location/next`. See `architecture.md` → "iOS: the platform now does part of
> our job" for the full cross-check (incl. the `CLServiceSession(.always)` foreground-start
> caveat their code does not guard).

## Motion / stop detection

| Option | Status | Notes |
|---|---|---|
| `isMoving` | Done | Initial state: `true` (default) streams until stop-detection settles; `false` arms the stationary geofence on the first usable fix (first-fix-then-arm in `start()`/`onLocation`, both twins). JVM-tested. Decision layer verified; the geofence path it arms is device-UNVERIFIED |
| `stopTimeout` | Done | |
| `stopDetectionDelay` | Done | |
| `disableStopDetection` | Done | |
| `stopOnStationary` | Done | Parking ends the whole session (via the `RequestStop` effect → host `stop()`) instead of arming a geofence. Both platforms (twin) |
| `stopAfterElapsedMinutes` | Done | Ends the session N minutes after it starts, checked on the tick. In-memory clock (resets on process relaunch). Both platforms (twin) |
| `motionTriggerDelay` | Done | Debounce (ms) before an automatic wake trigger engages moving; a confident `still` cancels it. Cancellable delayed transition in both twins, confirmed on the internal tick (so resolution is coarse, ~tick interval). JVM-tested |
| `triggerActivities` | Done | When set, only these activity types wake tracking from stationary; empty = any. Both platforms (twin) |
| `activityRecognitionInterval` | Done | |
| `minimumActivityRecognitionConfidence` | Done | `minimumActivityConfidence` |
| `disableMotionActivityUpdates` | Done | |
| `preventSuspend` | Excluded | See **Anti-goals** |

## Geofencing

| Option | Status | Notes |
|---|---|---|
| Infinite geofencing (paging) | Done | Implemented: monitor the nearest N + a proximity fence, re-page on its exit, emit `geofenceschange`. See below. Device-unverified |
| `geofenceProximityRadius` | Needs work | Not a user knob here: the proximity radius is sized automatically (see below). Could be exposed later as an explicit override |
| `geofenceInitialTriggerEntry` | Done | Android only: `GeofencingRequest.setInitialTrigger`; default true. No iOS equivalent for region monitoring |
| `geofenceModeHighAccuracy` | Needs work | Low-rate location updates while in geofence-only mode |

### Infinite geofencing: paging (implemented)

The single largest differentiator. The commercial SDK lets an app register thousands of
geofences while the platform caps simultaneous monitoring at **20 (iOS)** and **100
(Android)**.

What ships (`GeofencePager`, a pure twin decision layer + controller wiring):

1. every geofence lives in SQLite, unbounded;
2. the **nearest N** to the current position are monitored (N = cap − 2, reserving one slot
   for the stationary fence and one for the proximity fence): 18 on iOS, 98 on Android;
3. one **proximity fence** encloses that set. Its radius reaches the **near edge of the
   nearest _unmonitored_ fence** (floored at `MIN_PROXIMITY_RADIUS_M`), so the device cannot
   reach an unmonitored fence without first crossing the proximity fence, a stronger
   guarantee than the commercial SDK's fixed `geofenceProximityRadius`, which is why that
   knob is not exposed (the radius is computed, not configured);
4. exiting the proximity fence re-pages (nearest N recomputed) and emits `geofenceschange`
   with the `on`/`off` split. The re-page runs natively with no JS (invariant #4); the
   monitored-id set is persisted so the diff survives process death.

The paging **decision layer is unit-tested** (`GeofencePagerTest`). The **wiring**
(registration, proximity-exit re-page, `geofenceschange`) is compile-verified but **not yet
exercised on a device**. Like the rest of the geofence/wake path, it is OEM- and
latency-sensitive (iOS region events lag 3-5 min). Do not describe end-to-end paging as
working until a ~500-fence walk-out has been run on hardware.

## HTTP and persistence

| Option | Status | Notes |
|---|---|---|
| `url`, `method`, `headers`, `params` | Done | |
| `httpRootProperty` | Done | |
| `extras` | Done | Config-level extras merged under each location's extras (per-record wins on conflicts), in the serializer. Appears in emitted + uploaded payloads. Both platforms |
| `autoSync`, `autoSyncThreshold` | Done | |
| `batchSync`, `maxBatchSize` | Done | |
| `httpTimeout` | Done | Per-request upload timeout (ms); 0 keeps the built-in default. Android connect/read timeouts, iOS `URLRequest.timeoutInterval`. Both platforms (sync path not yet exercised against a server) |
| `maxDaysToPersist`, `maxRecordsToPersist` | Done | `prune()` |
| `persistMode` | Done | ALL(2)/LOCATION(1)/GEOFENCE(0)/NONE(-1). Pure `Config.shouldPersist` gates the four auto-insert sites in each controller; events still emit unconditionally, and explicit API inserts bypass it. Both platforms (twin), unit-tested |
| `disableAutoSyncOnCellular` | Done | WiFi/unmetered only. Android WorkManager `NetworkType.UNMETERED` constraint; iOS `URLRequest.allowsCellularAccess`. Both platforms (sync path not yet exercised against a server) |
| `disableProviderChangeRecord` | Done | Satisfied by construction: we never persist a `providerchange` record (only emit the event), so there is nothing to disable. Accepted in TS for config compatibility; inert natively |
| `locationsOrderDirection` | Done | `SQLQuery.order` |
| `Location.event` audit tag | Done | Rows are tagged `motionchange` / `activitychange` / `geofence` and persisted natively, so a background trace (incl. which channel woke a stationary device) is auditable with no JS listener attached |
| `locationTemplate` | Done | `{dotted.path}` substitution (pure `LocationTemplate`, JVM-tested, twin). Reshapes each location **in the HTTP body only**: the persisted row and `location` event stay canonical (a deliberate divergence; see note). A malformed template falls back to the canonical shape. Sync path not yet exercised against a server |
| `geofenceTemplate` | Done | Same engine, selected for rows whose `event` is `geofence`. Same unexercised-sync caveat |
| `authorization` | Needs work | Header attach **done**: `accessToken` sent as `Authorization: <scheme> <token>` on every upload (both platforms; explicit `headers` wins). The pure decision layer (expiry, header scheme, refresh-body substitution, token extraction) is implemented and JVM-tested (`Authorization`, twin). **Left (slice 2):** the live refresh HTTP call + token persistence + 401 retry. Sync path not yet exercised against a server |
| `transistorAuthorizationToken` | N/A | Vendor demo server |

> **Template scope.** Unlike the commercial SDK, which reshapes the record
> everywhere, `locationTemplate` / `geofenceTemplate` here apply **only to the
> HTTP request body**. The SQLite row and the typed `Location` delivered to JS
> stay canonical, so the public `Location` contract is never bent by a template.
> Tokens are dotted paths into the location payload (`{coords.latitude}`,
> `{activity.type}`, `{timestamp}`, `{uuid}`, `{odometer}`, `{isMoving}`, ...);
> an unknown path substitutes `null`, and if the substituted string is not valid
> JSON the record silently falls back to its canonical shape (a bad template
> never wedges the upload queue).

## Application / lifecycle

| Option | Status | Notes |
|---|---|---|
| `stopOnTerminate` | Done | `onTaskRemoved` |
| `startOnBoot` | Done | `BootReceiver` |
| `enableHeadless` | Done | Dispatcher implemented via `AppLoaderProvider` and RN `HeadlessJsTaskContext`; compiles, not yet verified on a device |
| `foregroundService` | N/A | Not optional here: the service *is* the Android design |
| `heartbeatInterval` | Needs work | Android: AlarmManager. iOS: only as far as BGAppRefreshTask allows |
| `schedule` | Needs work | Android: AlarmManager/JobScheduler. iOS: best-effort only |
| `scheduleUseAlarmManager` | Needs work | Ships with `schedule` |
| `reset` | Done | |
| `forceReloadOnLocationChange` | Excluded | See **Anti-goals** |
| `forceReloadOnMotionChange` | Excluded | ″ |
| `forceReloadOnGeofence` | Excluded | ″ |
| `forceReloadOnBoot` | Excluded | ″ |
| `forceReloadOnHeartbeat` | Excluded | ″ |
| `forceReloadOnSchedule` | Excluded | ″ |

### On `schedule`

Worth implementing, but document the asymmetry honestly. Android gets real scheduling:
`AlarmManager` is precise, `JobScheduler` is not, which is what `scheduleUseAlarmManager`
selects between. iOS has no equivalent: the commercial SDK drives its scheduler off app
pause/resume, recorded locations including SLC, and background fetch, so it is inherently
approximate. Do not advertise minute-accurate schedules on iOS.

## Permissions and UI

| Option | Status | Notes |
|---|---|---|
| `locationAuthorizationRequest` | Done | |
| `backgroundPermissionRationale` | Done | Android prominent disclosure (`{title, message, positiveAction, negativeAction}`) shown by `requestPermission()` **before** the background-location prompt. `{applicationName}` / `{backgroundPermissionOptionLabel}` substituted; a warning is logged if the message fails Play's wording rules (pure `Disclosure`, JVM-tested). No-op on iOS (OS owns the always prompt). Dialog display is device-UNVERIFIED |
| `locationAuthorizationAlert` | Excluded | See **Anti-goals** |
| `disableLocationAuthorizationAlert` | Excluded | ″ |
| `notification` (+ `notificationTitle`/`Text`/`Color`/`SmallIcon`/`ChannelName`/`Priority`) | Done | Nested object; the flat aliases are deprecated upstream. `text` gaining live template tokens (`{odometer}`/`{distance}`/`{speed}`/`{elapsed}`, Android) is roadmap Milestone 5, batched with `locationTemplate` |
| `notificationLargeIcon` | Done | Android only: drawable/mipmap name decoded to a Bitmap and set on the FGS notification |

> **Live Activity / Dynamic Island (iOS) and the Android 16 "Live Updates" chip are not gaps. They are a
> documented extension point.** The commercial SDK leaves them app-side too. The library stays UI-less
> (see **Anti-goals**): it ships the mandatory Android notification (with the live template above) and
> exposes what an app needs to build the rest itself: the `onLocation`/`onMotionChange` events for the
> foreground, plus a **background-safe native signal** (iOS `NotificationCenter` / Android broadcast, fired
> on the persistence step so it survives the JS-less wake path) for a widget that must update while
> suspended. See roadmap **Milestone 5**, Tiers 1-2.

## Debug and logging

| Option | Status | Notes |
|---|---|---|
| `debug` | Done | Config only; no sound FX, and none planned |
| `logLevel` | Done | |
| `logMaxDays` | Needs work | Ships with the logger |
| Built-in logger (`getLog`, `uploadLog`, `destroyLog`) | Needs work | One more SQLite table plus helpers. High debugging value |
| `emailLog` | Excluded | Pulls `MFMailComposeViewController`/UIKit into the tracking layer |

---

## Anti-goals

Not oversights. Each is a deliberate decision, and the README should say so rather than
leaving a silent gap.

### `preventSuspend` (iOS)

Keeps the app from being suspended by abusing a repeating heartbeat. It works against the
platform's intent, costs battery continuously, and is exactly the pattern App Review looks
for. A library whose stated goal is platform-correct behaviour should not ship it.

### `forceReloadOn*` (Android, 6 options)

Relaunches the app's UI when an event fires. Modern Android background-activity-launch
restrictions block most of this, and behaviour on Chinese OEM ROMs is unpredictable enough
that it cannot be documented truthfully. Headless tasks serve the real need (reacting to
an event without UI) and do it within the rules.

### `locationAuthorizationAlert` / `disableLocationAuthorizationAlert` (iOS)

The SDK constructs an alert when location services are off. A tracking library should not
build UI: it cannot match the host app's design, localisation or navigation state. Emit
`providerchange` and let the app decide. This is a smaller API and a better one.

### `emailLog`

Drags a UIKit view controller into a layer that otherwise runs headless. `uploadLog` to a
URL covers the diagnostic need without the dependency.

### `transistorAuthorizationToken` and the demo server

Tied to the vendor's hosted infrastructure.

### `foregroundService` as a toggle

On Android the foreground service is not optional in this design: it is the mechanism that
keeps the process alive and keeps the platform's background-start restriction from applying.
Making it switchable would ship a configuration that silently stops working.

### Reverse-geocode / geocode

A convenience lookup (coordinates ↔ address) with no bearing on tracking: it touches none of the
state machine, the queue, the wake path or battery. The commercial SDK this project reimplements
does not offer it either, so it is not a parity gap: the Yes in the three-way table above belongs
to `expo-location/next`, and that is the point. An app that wants geocoding should use
`expo-location`, which is free, better-maintained for that one job, and almost certainly already a
dependency.

Bundling it would also import problems that are not this library's to own: the platform geocoders
are rate-limited (iOS `CLGeocoder` ~1 sustained request/min; Android `Geocoder` network-bound and
throttled) and Android reverse-geocoding is frequently Play-Services-backed (`Geocoder.isPresent()`
can be `false`), which cuts directly against the GMS-free `locationProvider: 'android'` path.

For the one real use case, showing a human-readable address while tracking, do it app-side on the
`onLocation` event, or, better for the synced track, **reverse-geocode server-side**: cacheable,
not per-device rate-limited, and far cheaper at volume.

---

## Method and event parity

The commercial SDK exposes 51 native methods and 16 subscribable events. This repo
implements the full event set (11 of theirs plus `locationerror`; `boot`, `terminate`,
`schedule`, `notificationaction` are tied to features in the Needs-work/Excluded rows) and the following method
gaps:

| Method | Status |
|---|---|
| `watchPosition` / `stopWatchPosition` | stub: returns the normal `location` stream |
| `startSchedule` / `stopSchedule` | ships with `schedule` (Needs work) |
| `getLog` / `emailLog` / `uploadLog` / `destroyLog` | ships with the logger (Needs work) |
| `playSound` | Excluded: debug sound effects |
| `registerPlugin` | N/A: vendor license telemetry |
| `getSensors` | Done: returns `{ platform, accelerometer, gyroscope, magnetometer, ... }`; Android via `SensorManager` (+ `significantMotion`), iOS via `CMMotionManager`/`CMMotionActivityManager` (+ `motionHardware`) |
| `requestSettings` / `showSettings` | partially covered by `openSettings(target)`: `target` adds `'autostart'` for the OEM auto-start manager |
| `requestIgnoreBatteryOptimizations` | Done: one-tap Doze-exemption dialog (plugin `enableBatteryOptimizationExemption`) or settings-list fallback; the field wake-up fix on Doze-aggressive OEMs |
| `isAutoStartEnabled` | Beyond the commercial surface: reads the OEM auto-start switch as a tri-state `enabled`/`disabled`/`unknown` (MIUI only, via a reflected app-op); lets onboarding verify the other half of the Doze fix instead of sending the user in blind |
| `insertLocation` | Done (minimal: expand field coverage) |
| `finishHeadlessTask` | plumbed; no-op until the dispatcher lands |

Everything else in their surface is implemented or has a direct equivalent.
