# Architecture

> **English** and [Tiếng Việt](architecture.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

> Diagrams: `diagrams/expo-background-geolocation.drawio`, page **"Layer architecture"**.

![Layer architecture: the six layers on both platforms, with the orchestration singleton outliving the disposable module facade](../diagrams/exports/layer-architecture.png)

## The one-paragraph version

An app talks only to the TypeScript facade. The facade calls a native Expo module, which
is a thin declarative façade over a process-wide `TrackingController` singleton. The
controller owns a pure `MotionStateMachine` that decides *what should happen*, and a set
of engines that carry it out against platform APIs. Every location is written to SQLite
before it is emitted to JS, and uploaded from the queue by a separate sync path. Durable
state lives in key-value storage and SQLite, never in memory, because the OS can start
this code in a process that has no UI and no JavaScript.

## Four layers

### 1. TypeScript (`src/`)

The only layer an app imports. Three files:

| File | Role |
|---|---|
| `types.ts` | `Config`, `Location`, `Geofence`, event payloads, const-object enums |
| `BackgroundGeolocationModule.ts` | `requireNativeModule` binding, typed against the event map |
| `index.ts` | The `BackgroundGeolocation` facade: validation, subscription wrapping, headless registration |

This layer holds no state and makes no decisions beyond input validation. It exists to
give one ergonomic, strictly-typed surface over two native implementations.

Enums are `as const` objects rather than TypeScript `enum`, so they survive Babel under
`isolatedModules` and are usable as runtime values.

### 2. Native module façade

`BackgroundGeolocationModule.kt` / `BackgroundGeolocationModule.swift`.

Pure Expo Modules DSL: `Name`, `Events`, `AsyncFunction`, `OnCreate`, `OnDestroy`. Every
function body is one or two lines delegating to the controller.

This layer is **disposable**. It is constructed and destroyed with the React context: on
fast refresh, on JS teardown, on an Android configuration change. `OnCreate` attaches
`TrackingController.eventSink`; `OnDestroy` detaches it. Nothing else of consequence
happens here.

Compared with the TurboModule approach this replaces, there is no codegen spec, no
`ReadableMap`/`WritableMap` marshalling, no `addListener`/`removeListeners` stubs and no
`#ifdef RCT_NEW_ARCH_ENABLED`. Plain `Map<String, Any?>` / `[String: Any]` crosses the
bridge, and `Events(...)` + `sendEvent(...)` replaces `RCTDeviceEventEmitter`.

### 3. Orchestration

`TrackingController`: a singleton (`object` in Kotlin, `static let shared` in Swift).

It is a singleton precisely because it must outlive the module. Three distinct entry
points can drive it:

1. the Expo module, when JS is running
2. `TransitionReceiver` / `BootReceiver` (Android) or `BackgroundGeolocationAppDelegate`
   (iOS), when the OS started the process for a location event and no JS exists
3. `SyncWorker` (Android), running in WorkManager

Its responsibilities: own the state machine, execute the `Effect`s the machine emits,
convert platform observations into machine input, persist durable state after every
transition, and forward events to JS *if* a sink is attached.

`requireInit()` / `initializeIfNeeded()` is idempotent and is called at the top of every
entry point, because any of them may be first.

### 4. Engines and stores

| Component | Responsibility |
|---|---|
| `MotionStateMachine` | Decides. Pure; no platform APIs; injectable clock |
| `LocationEngine` | Starts/stops location hardware and activity recognition |
| `GeofenceEngine` | Registers OS regions: the internal stationary fence and user geofences |
| `LocationStore` | SQLite: the upload queue and the geofence registry |
| `SyncWorker` / `SyncService` | HTTP upload with claim/release semantics |
| `TrackingService` (Android) | Foreground service keeping the process alive |

The engines are deliberately dumb. They start and stop things when told and forward
observations. **No policy lives in them**. That is what makes the state machine testable
in isolation and what keeps the two platforms behaving the same.

## Why a pure state machine

`MotionStateMachine` consumes observations and returns a list of `Effect` values for the
caller to perform:

```
StartLocationUpdates(distanceFilter, interval)
StopLocationUpdates
SetStationaryGeofence(lat, lon, radius)
ClearStationaryGeofence
EmitMotionChange(isMoving, fix)
RecordLocation(fix, isMoving)
Log(message)
```

Three consequences worth the indirection:

- **Testable without a device.** The hardest bugs in this category are timing bugs in stop
  detection. With an injectable clock they are unit tests, not an afternoon of driving.
- **Comparable across platforms.** The Kotlin and Swift versions can be diffed by eye.
- **One place to change policy.** Tuning happens in one file per platform, not scattered
  across callbacks.

See `state-machine.md` for the algorithm itself.

## Durable state

Nothing that matters lives in memory. The OS can kill the process between any two events.

| What | Where |
|---|---|
| Config | SharedPreferences / UserDefaults, as one JSON blob |
| `enabled`, `trackingMode` | SharedPreferences / UserDefaults |
| `motionState`, `odometer` | SharedPreferences / UserDefaults, written after every transition |
| Location queue | SQLite `locations` |
| Geofence registry (all fences, unbounded) | SQLite `geofences` |
| Monitored-geofence id set (the paged subset) | SharedPreferences / UserDefaults |

Config is a single JSON blob rather than individual keys so that adding an option needs no
migration, and so a partial write cannot leave a half-updated config.

`LocationStore` uses raw SQLite on both platforms (`SQLiteOpenHelper` and the `sqlite3` C
API) rather than Room, Core Data or a package. The reason is the wake path: this store is
opened from broadcast receivers, a foreground service and a WorkManager worker, in a
process that may have no React context. Zero dependencies keeps that boring. It also
rules out `expo-sqlite`, which needs a live JS runtime.

## Queue semantics

The upload queue is the part most likely to lose data if done naively, so it uses an
explicit claim:

1. `claimBatch(limit)` selects pending rows and marks them `locked = 1` in one transaction
2. upload
3. on success → `delete(uuids)`
4. on transient failure → `release(uuids)`, retry later
5. on a status in `httpDropStatuses` → `delete(uuids)`, because retrying forever wedges
   the whole queue behind one poisoned record
6. on startup → `releaseAll()`, recovering anything a crash left claimed

A crash at any point loses nothing and duplicates nothing.

## Core vs optional: the queue is the contract

Not every layer carries the same weight. The capture pipeline (motion decision, location
hardware, and the durable SQLite queue) is the core value and cannot be moved out of the
module. HTTP sync is a reference transport: built in and useful, but one replaceable consumer
of the queue, not part of the core.

The dividing line is invariants #4 and #5. The wake path runs with no JS and must persist
natively, writing to SQLite before anything else. That rules out any user-space or
JS-provided store, so persistence is not an extension point. It is the foundation that makes
"capture while the app is dead" possible at all.

Sync is different. Uploading is not load-bearing for capture: a location is safe the moment it
is in SQLite, whether or not it is ever uploaded. So the uploader is deliberately kept at
arm's length from the core:

- It is **opt-in at runtime.** With no `url` configured, both `SyncWorker` (Android) and
  `SyncService` (iOS) no-op. Android additionally gates on `autoSync` and `autoSyncThreshold`.
  Nothing uploads until you ask for it.
- The **queue itself is the public contract.** `getLocations(query)`, `getCount()`,
  `destroyLocations()` and `insertLocation()` expose the same rows the built-in uploader
  drains; `sync()` triggers that uploader on demand.

### Bring your own transport

Because the queue is public, replacing the built-in uploader needs no fork and no new native
code:

1. Leave `url` unset and `autoSync` off.
2. Read pending rows with `getLocations()`.
3. Send them with your own client (a backend SDK, gRPC, GraphQL, a signed endpoint, whatever
   your auth needs).
4. On success, call `destroyLocations()` to clear the queue.

This path runs only while JS is alive. That is the one thing a custom transport gives up, and
it is exactly what the built-in uploader exists to provide.

### Why the uploader stays in the module anyway

The part of sync worth keeping native is the part a JS drainer cannot reproduce: draining the
queue when JS is dead. `SyncWorker` runs under WorkManager, which survives process death and
Doze; `SyncService` holds a `beginBackgroundTask` assertion (and is slated to move to a
background `URLSession` so uploads survive suspension, `TODO(background-session)`). A
user-space drainer only runs in the foreground, so extracting the uploader into a separate
package would trade away the one sync capability that justifies it being native at all. The
foreground drain is already free via the queue API; the background drain is the value add.

So the module keeps both, with an explicit boundary: the queue is a stable contract, the
uploader is a default implementation behind it. If the uploader is ever physically extracted,
the seam is the queue API, not SQLite, and the cost of that split is losing background upload,
not losing data. A planned config-plugin flag, `enableHttpSync` (`TODO(http-sync-optout)`),
would drop the uploader's declared surface (permissions, dependency, background mode) for apps
that only ever bring their own transport; it is scoped in `roadmap.md` and not yet
implemented.

> Status: the built-in HTTP sync is unverified end to end (no server has been wired against
> it), and the iOS background `URLSession` is still a `TODO`. Until both are exercised, treat
> the built-in uploader as a reference path and prefer bring-your-own-transport if you need
> upload in production today.

## Geofence paging ("infinite geofencing")

Both platforms cap simultaneously-monitored regions (iOS 20, Android 100), but an app may
register far more. The registry in SQLite is unbounded; what the OS actually watches is a
paged subset, decided by the pure `GeofencePager` and applied by
`TrackingController.repageGeofences()`:

- Monitor the **N nearest** fences to the current position, `N = cap − 2` (reserving one slot
  for the stationary fence and one for the proximity fence): 18 on iOS, 98 on Android.
- Enclose them in one **proximity fence** whose radius reaches the near edge of the nearest
  *unmonitored* fence (floored at `MIN_PROXIMITY_RADIUS_M`). This is why no
  `geofenceProximityRadius` knob is exposed. A fixed radius could let the device reach an
  unmonitored fence without crossing the proximity fence first, which the computed radius
  prevents by construction.
- Exiting the proximity fence re-pages and emits `geofenceschange {on, off}`. Like the
  stationary-fence wake, this runs with **no JS** (invariant #4): the re-page reads SQLite,
  prefs and the triggering fix, and the monitored-id set is persisted so the on/off diff
  survives process death.

`GeofencePager` is a pure twin with JVM unit tests, like the state machine. The engines stay
dumb. They register exactly the set handed to them. One platform asymmetry is forced by the
OS: Android re-pages *incrementally* (only newly-nearest fences are re-registered) because
`GeofencingClient` re-fires the initial-enter trigger on re-registration; both iOS tiers
reconcile against the full set (re-adding a monitored region does not re-fire), so the
controller drives iOS with a single `sync(full)`.

> Status: the paging **decision layer** is unit-tested and both platforms compile, but the
> end-to-end **wake/re-page path is not yet verified on a device**. It shares the OEM
> broadcast-suppression and 3-5 min region-latency risk of the rest of the geofence path.

## Platform differences that reach the architecture

### Android: the process can die, and restarting it is restricted

The wake path is `geofence exit → TransitionReceiver → TrackingController.requireInit() →
restore from prefs/SQLite → start foreground service`. The restriction that shapes
everything: apps targeting Android 12+ cannot start a foreground service from the
background, and a `location`-type service cannot be created while backgrounded at all
without `ACCESS_BACKGROUND_LOCATION`.

Consequence: the foreground service stays up for the whole tracking session. Battery
saving comes from turning the location hardware off while stationary, not from stopping
the service. An idle foreground service with no wakelock and no location request costs
almost nothing.

> Diagram page: **"Android process lifecycle"**.

![Android process lifecycle: the wake path from a stationary-fence exit through the ACCESS_BACKGROUND_LOCATION gate, plus process death and the boot path](../diagrams/exports/android-process-lifecycle.png)

### iOS: the platform now does part of our job

`CLLocationUpdate.liveUpdates` (iOS 17+) pauses itself while stationary and resumes on its
own, and can relaunch a terminated app in the background when updates are ready. That
overlaps directly with our stationary-geofence mechanism, and the OS does it better
because it sees sensor data we cannot.

So the implementation tiers by deployment target (floor **16.4**). The seam is two
protocols, `LocationDriver` (continuous fixes) and `RegionMonitor` (geofences), that
`TrackingController` drives through `#available`, so the API underneath is swapped per tier
without the state machine knowing which one is running:

| Target | Hardware control | Authorization | Regions |
|---|---|---|---|
| iOS 18+ | `liveUpdates` + `CLBackgroundActivitySession` (`LiveUpdatesDriver`) | `CLServiceSession(.always)`, started in foreground (**not yet wired**) | `CLMonitor` (`CLMonitorRegionMonitor`) |
| iOS 17 | `liveUpdates` + `CLBackgroundActivitySession` (`LiveUpdatesDriver`) | implicit | `CLMonitor` (`CLMonitorRegionMonitor`) |
| iOS 16.4-16.x | `CLLocationManager.startUpdatingLocation()` (`LocationEngine`) | `requestAlwaysAuthorization()` | `CLCircularRegion` (`GeofenceEngine`) |

On iOS 17+ the state machine demotes from hardware controller to policy engine: elastic
`distanceFilter`, odometer, accuracy gating, persistence, sync. Stop detection becomes the
platform's problem, and its pause/resume reaches the shared policy through the twin input
`onPlatformStationary(isStationary:)`, gated by `platformManagesMotion`, a flag Android
never sets, so the twin stays comparable line for line.

**Status: read before claiming any of this works.** The Legacy (16.4) tier is the
originally sim-verified foreground path. The iOS 17 tier (`LiveUpdatesDriver`,
`CLMonitorRegionMonitor`) is **written and compiles on the simulator but is UNVERIFIED on
device**: self-pause/resume, the background session, and `CLMonitor`'s minutes-long boundary
latency can only be exercised on a physical iPhone. The iOS 18 `CLServiceSession(.always)`
authorization and the `AppDelegate` background-relaunch rebuild are now **wired (slice 3):**
`resumeAfterRelaunch()` rebuilds the `liveUpdates` loop, its `CLBackgroundActivitySession` and
(iOS 18+) its `CLServiceSession(.always)` from `didFinishLaunching`, before JS;
`LiveUpdatesDriver` holds the service session for the whole session. This **compiles on the
simulator but is still UNVERIFIED on device**: relaunch, background delivery and the iOS 18
session behaviour can only be exercised on a physical iPhone (`TODO(live-verify)`). The remaining
slice-3 hardening is now landed too (slice 3b, compile-only): `TrackingController` and its three
callback protocols are `@MainActor`, so the "everything on main" invariant is compiler-enforced
(off-actor boundaries, CoreLocation delivery, the `CLMonitor`/liveUpdates hops, the ticker, the
background-queue sync callbacks, reach it through `MainActor.assumeIsolated`/`Task { @MainActor }`),
and `Config.load()` now overlays persisted keys onto a default rather than failing the whole decode
when a field is missing. Until the modern tier has run on hardware, it is written code, not a working
feature.

> **Cross-check: Expo's own `expo-location/next` (SDK 58) ships this same tier and confirms
> the design.** Its iOS path is `CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession`
> (iOS 18: `CLServiceSession(.always)`), with significant-change relaunch only on its legacy
> `CLLocationManager` fallback, the exact split in the table above. Two points fall out of
> reading its source (`packages/expo-location/ios/next/Position/`):
> - **Our `onPlatformStationary` hook is the deliberate extra, not a gap.** `expo-location/next`
>   never reads `CLLocationUpdate.isStationary`; it yields `update.location` and treats the
>   `nil` of a stationary update as "emit nothing, keep waiting," delegating pause/resume wholly
>   to the OS. It can afford to: it has no state machine, odometer, `motionchange` event or
>   stationary audit row. We cannot: `LiveUpdatesDriver` reads `update.isStationary`
>   (`LiveUpdatesDriver.swift:102`) precisely so the demotion reaches the shared policy and the
>   wake is observable. A thin binding discards the signal; a tracker must keep it.
> - **Do not copy their authorization pattern when wiring slice 3.** `expo-location/next` creates
>   `CLServiceSession(.always)` unconditionally on its background path, with no foreground-start
>   guard, whereas `CLServiceSession(.always)` can only be *started* in the foreground. Our iOS
>   18 row keeps that discipline ("started in foreground, not yet wired"); honour it rather than
>   inherit their unguarded construction.
>
> `CLMonitor` scope matches on both sides: on the modern tier it monitors user geofences only
> (`CLMonitorRegionMonitor.swift:20`), because `liveUpdates` owns stationary detection, which
> also keeps the `ios-clmonitor-crash` blast radius on the geofencing feature, not core tracking.

> Diagram page: **"iOS tiered strategy"**.

![iOS tiered strategy: which CoreLocation API is used per deployment target, across iOS 18+, iOS 17, and iOS 16.4 to 16.x](../diagrams/exports/ios-tiered-strategy.png)

## What is deliberately not in the architecture

- **No app-launching on events.** Android's background-activity-launch restrictions make
  it unreliable and OEM ROMs make it unpredictable. Headless tasks instead.
- **No keep-alive tricks.** No heartbeat abused to prevent suspension.
- **No UI.** The library emits `providerchange`; the app decides whether to show an alert.
- **No vendor services.** No demo server, no hosted token endpoint.

Rationale for each is in `parity.md`.
