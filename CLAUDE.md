# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this project is

`expo-background-geolocation` — an MIT-licensed, **Expo Modules**-based background
location tracking library for Android and iOS. It is a from-scratch
reimplementation of the feature category served commercially by
`react-native-background-geolocation` (Transistorsoft), with **no proprietary
binary dependency**: everything runs on open platform APIs
(FusedLocationProvider / CoreLocation).

Scope target is **Tier 1+2**: reliable tracking while the app is foregrounded,
backgrounded or suspended, with battery-conscious motion-based stop detection.
Surviving force-quit is explicitly **out of scope** — see `docs/platform-compliance.md`.

## Current status — read before claiming anything works

| Layer | Status |
|---|---|
| `src/`, `plugin/` TypeScript | compiles clean under `tsc --strict` |
| `android/` Kotlin | compiles (Gradle `assembleDebug`). First build needed one fix: `requestPermission` passed lambdas to a `Promise`-taking helper |
| `ios/` Swift | compiles (xcodebuild, Xcode 27.2 / Swift 6.4.2); no changes were needed |
| On device / simulator | Android (Redmi Note 8 Pro, API 30): foreground **and** background delivery while moving verified on hardware, incl. a no-whitelist / autostart-off run; stop-detection and deep-Doze FGS-survival verified. The stationary→moving wake path does **not** fire on this OEM without a battery-optimization exemption, but **does** fire once exempted (A/B verified — see below), along with user-geofence boundary crossing. The shipped reliability flow is verified on hardware too: the `event` audit-row migration (v1→v2) and `isAutoStartEnabled()` reading MIUI's auto-start app-op. iOS: the foreground path **ran on a simulator** (iPhone 17, iOS 27.2). First **physical-iPhone** run (12 Pro Max, iOS 27.2): the **stop/teardown path is verified** — after `stop()` the location indicator goes dark, a force-quit app is no longer relaunched, and `start()` re-arms geofences (the stop-indicator `RegionMonitor.teardown()` fix). Background/suspended delivery and the rest of the modern tier are still simulator-only |

The first build pass (2026-12-06) is done. What ran end to end on Android hardware and the iOS
simulator: the `ready` event over the native→JS bridge, the config plugin's Info.plist / manifest
permission strings, `requestPermission` (Android resolved ALWAYS via the API-30 settings redirect),
`start` → a real/simulated location fix → odometer → the SQLite queue, the Android foreground service
(`isForeground=true` with its notification), and `stop` tearing the service down while retaining the queue.

**Android background delivery while moving (2026-12-06):** verified on the Redmi Note 8 Pro across two
runs, app backgrounded with the screen off, measured by direct SQLite row inspection (not the UI).
Run 1 (Doze-whitelisted, best case): 289 fixes over 33 min at ~3 s cadence, avg accuracy 2.8 m, ~6.5 km.
Run 2 (**realistic hostile config — no Doze whitelist, MIUI autostart off, background app-op at
default**): 206 fixes over 36.5 min at ~8.6 s cadence while moving, avg accuracy 3.8 m, ~2.3 km. In both
runs the process (pid unchanged) was never killed and the foreground service stayed `isForeground=true`
throughout. Most large inter-fix gaps coincided with near-stationary stretches (distance filter
suppressing), not dropouts — though run 2 had one ~5.6 min gap that could not be fully disambiguated
from the filtered data (`is_moving` stayed 1); delivery resumed cleanly after.

**Known limit found:** under Android's explicit **"Restricted"** background bucket
(`RUN_ANY_IN_BACKGROUND=ignore`), the FGS is demoted (`isForeground=false`) the instant the app
backgrounds — background delivery breaks there. That is an opt-in user setting, not the default.

The odometer is accurate for real movement (~10–13 m per 3 s fix) but was observed to over-count
badly at session start (first fixes summed stale/cached FusedLocationProvider positions: 0 → ~22 km
in ~84 s with speed 0). A `speedJumpFilter` (default 300 m/s, 0 disables) now excludes any odometer
segment whose implied speed is physically impossible — the guard both twins apply in
`accumulateOdometer`. It is implemented and unit-tested on the JVM (the decision layer now computes
distance with a pure Haversine, so the odometer/speed logic is device-independent and testable), but
**not yet re-verified on the device against the original 22 km trace** — don't call the field bug
closed until that run is repeated.

**Stop-detection, deep Doze and the wake path (2026-12-06, same device):** Verified — motion-based stop
detection fires: after ~5.5 min stationary (`stopTimeout` 5 min) the machine demoted to STATIONARY
(`→ STATIONARY`), the continuous location hardware turned **off** (no fixes written for 11 min, no
location request in `dumpsys location`), and the stationary geofence was armed. The foreground service
**survives forced deep Doze** (`dumpsys deviceidle force-idle`, not whitelisted): `mState=IDLE`, pid
stable, `isForeground=true`. The resume path works end to end: `changePace(true)` → MOVING, hardware back
on, fix recorded.

**But the field wake path FAILED.** With the app stationary/armed, backgrounded, screen off, not
whitelisted (MIUI autostart off), a real out-and-back walk delivered **zero** geofence-exit and **zero**
activity-transition broadcasts — the app never woke, tracking never resumed. This is **not a code bug**:
`GeofenceEngine.setStationaryGeofence` (EXIT transition), `TransitionReceiver` (declared, `FLAG_MUTABLE`,
routes EXIT → `onStationaryExit` → `toMoving`), the independent activity backstop in
`MotionStateMachine.onActivityChange`, and the resume machinery are all correct. Two independent OS→app
delivery channels failing at once is the signature of **OEM background-broadcast suppression** (Xiaomi and
peers) for an app without a battery-optimization exemption. See `TODO(oem-wake)` in `GeofenceEngine.kt`.
The mitigation — **now shipped** (`requestIgnoreBatteryOptimizations()`, `openSettings('autostart')`, the
readable-state `isAutoStartEnabled()` tri-state, plugin `enableBatteryOptimizationExemption`, + docs) — was
a first-class "disable battery optimizations / allow autostart" request, not a state-machine change; it is
also more evidence for the roadmap's move to `CLLocationUpdate.liveUpdates` (iOS) and reconsidering a
low-power keep-alive location request over geofence-only wake (Android).

**A/B follow-up — the exemption fixes it: VERIFIED (2026-12-06, same device).** The identical setup
(stationary, backgrounded, screen off, MIUI autostart off), but WITH the battery-optimization exemption
applied (the Doze whitelist — what `requestIgnoreBatteryOptimizations()` grants), was re-run. After ~2 h
stationary with the GPS hardware off, a real out-and-back walk **woke the app**: 95 background fixes over
~17 min, all `is_moving=1`, avg accuracy 3.7 m, ~1.12 km odometer, ~10 s cadence, pid unchanged, FGS
`isForeground=true` throughout — against **zero** fixes un-exempted. Root cause (OEM broadcast suppression)
and fix (the exemption) are both confirmed. The GMS geofencing subsystem starting by broadcast 4 s before
the first fix points to the **geofence-exit** channel as the trigger. **User-geofence boundary crossing is
also now VERIFIED** from the same run: the walk recorded an **EXIT at 20:03:15 and an ENTER at 20:14:26** on
the user fence (persisted as location rows carrying `geofence_identifier`/`geofence_action` — the SDK's
model; `TrackingController.kt:156`, `TrackingController.swift:237`). The JS event sink was absent while
backgrounded, but persistence is native and unconditional (invariant #5), so the DB captured every geofence
event with no JS alive. Those geofence rows carry an `event` column (`geofence`); that column also tags
`motionchange` and `activitychange` rows — so a background trace is auditable with no JS alive. All three
tags are device-verified on Android (the `activitychange` row via a real `ActivityTransitionResult`
broadcast through `TransitionReceiver` → `onActivity` → persist: `event=activitychange`,
`activity_type=walking`, `activity_confidence=100`), as is the v1→v2 migration (637 rows preserved). On the
iOS **simulator** the `activitychange` persistence twin is verified too (`onActivity` → row, `event` column
present and positioned last per the idempotent-ALTER design) — but note `CMMotionActivityManager` is
unavailable on the simulator (`isActivityAvailable()` false), so the Core Motion → `onActivity` *delivery*
that produces the row can only be verified on a physical iPhone. The one remaining observability gap is the
*internal* wake trigger itself (the stationary-fence exit), still not written as an audit row.

**M1 (tiered iOS rewrite) is now CODE-COMPLETE — compiles, device-UNVERIFIED (2026-12-11).** The whole
modern iOS tier is written and builds clean on the simulator (iPhone 18 Pro, Xcode 27.2): the
`LocationDriver`/`RegionMonitor` seam (slice 1); `LiveUpdatesDriver` over `CLLocationUpdate.liveUpdates`
+ `CLBackgroundActivitySession` and `CLMonitorRegionMonitor` over `CLMonitor` (slice 2); the
background-relaunch rebuild incl. iOS 18 `CLServiceSession(.always)` held for the session (slice 3a);
and `@MainActor` isolation across `TrackingController` + its three callback protocols with `Config.load()`
decode-robustness (slice 3b). **Code-complete is not working:** none of the modern tier's defining
behaviours — self-pause/resume, background session, background relaunch, the iOS 18 session, `CLMonitor`
boundary firing, or the concurrency changes over the Legacy path — can be exercised on a simulator. What
remains for M1 is entirely a **physical-iPhone** verification pass (`TODO(live-verify)`; see the
free-Apple-ID path in `docs/roadmap.md`).

**M1 partial physical-iPhone verification (2026-12-16).** The modern tier has now run on a real
iPhone (12 Pro Max, iOS 27.2). Verified on device: the **stop/teardown path** — `stop()` fully releases
the modern-tier location clients (`LiveUpdatesDriver.stopUpdates()` invalidates the
`CLBackgroundActivitySession` / `CLServiceSession`, and `RegionMonitor.teardown()` removes every
`CLMonitor` identifier, cancels the `events` subscription and drops the monitor instance), so the iOS
location indicator goes dark, iOS stops relaunching a force-quit app, and `start()` re-arms geofences
from the SQLite registry. This was a real bug fixed here: the old `stop()` called `removeAll()`, which
dropped only the monitored conditions and left the named `CLMonitor` + its subscription alive as a
durable background-location registration — which is why the indicator stayed lit and the force-quit app
kept being relaunched. Still **not** exercised on device: self-pause/resume, background/suspended
`liveUpdates` delivery, and a genuine OS relaunch of a terminated app during an active tracked session.

**Still unverified / known-failing — do not describe these as working:** most of the iOS modern tier
(code-complete, compiles; only the stop/teardown path has run on a physical iPhone — see the M1 partial
verification above); iOS foreground/background/suspended *delivery* (has only run on a simulator); iOS
self-pause/resume and genuine OS relaunch of a terminated app during a tracked session (not exercised on
device); **iOS** HTTP sync (`SyncService.swift` is not exercised — the Android batch-upload path is now
verified, see below); and the Android boot/headless path (`HeadlessDispatcher` is now implemented but
not yet exercised on a device, `TODO(headless-verify)`; `BootReceiver` likewise unverified). (The Android
**field wake path with a battery-optimization exemption** and **user-geofence boundary
crossing** are now verified — see the A/B follow-up above; without the exemption it does not wake.)

**HTTP batch sync (Android) is now device-verified end to end (2026-12-16).** On the Redmi, the library's
queue → `SyncWorker` → HTTP path was driven with `insertLocation`-seeded rows against a live HTTP server:
a single `POST` carried the whole batch (config `params` merged in, `httpRootProperty` wrapping the
location array), the server's 2xx drained the queue, and a second `sync()` over the empty queue was a
correct no-op. This required a real fix. Android release builds minify with R8 in full mode, which
stripped WorkManager's `OverwritingInputMerger` — WorkManager instantiates the WorkSpec's InputMerger
reflectively by class name, so the job failed with "Could not create Input Merger" and was torn down
**before** `SyncWorker.doWork()` ever ran. The queue then silently never uploaded in any minified release
app, the examples included (this is why earlier food-delivery driver runs left no server rows). The
library's consumer ProGuard rules now keep every `androidx.work.InputMerger`; they already kept the
`WorkDatabase`, which had fixed only the earlier *launch* crash, not this runtime one. iOS HTTP sync is
still unverified.

**Do not describe this library as working, tested, feature-complete or production-ready beyond the
device/simulator-verified foreground path above** — in README, docs, commit messages or npm metadata —
until the relevant native path has actually been exercised. The open-source prior art in this category
is full of repos whose READMEs claim parity over code that was never driven; the single biggest
differentiator available to this project is not doing that. If asked to write marketing-style copy about
capabilities, state what is verified and what is not.

## Architecture invariants

These are not style preferences. Breaking any of them causes field failures that are
expensive to diagnose.

### 1. No tracking logic in the Expo module files

`BackgroundGeolocationModule.kt` / `.swift` are declarative façades only. They are
constructed and destroyed with the React context — on reload, on configuration change,
on JS teardown. Tracking must not be interrupted by that.

All orchestration lives in the `TrackingController` singleton. All state that must
survive process death lives in SharedPreferences/UserDefaults (config, enabled flag,
motion state, odometer) or SQLite (location queue, geofence registry). **Never hold
durable state in a field on the module.**

### 2. The two state machines are twins

`android/.../MotionStateMachine.kt` and `ios/MotionStateMachine.swift` are deliberately
line-for-line comparable. When they drift, the platforms behave differently and the
library stops being trustworthy. **Change both in the same commit, or neither.**

Both take an injectable clock and touch zero platform APIs. That is on purpose: the
entire decision layer is unit-testable without a device. Add tests there first.

### 3. The Android foreground service stays up for the whole session

The intuitive design is to stop the service when the device goes stationary and restart
it on the geofence exit. **Do not.** Apps targeting Android 12+ cannot start a foreground
service from the background, and a `location`-type foreground service specifically cannot
be *created* while the app is backgrounded unless `ACCESS_BACKGROUND_LOCATION` is granted.
Relying on that restart path is how tracking silently dies on real devices.

Battery saving comes from `LocationEngine.stopUpdates()` — the location hardware is off
while stationary — not from killing the service.

### 4. The wake-up path runs without JS

`TransitionReceiver` (geofence/activity broadcast) and `BootReceiver` can be started by
the OS into a process where the JS bundle has never loaded. Anything they need must come
from SharedPreferences and SQLite. Same on iOS via
`BackgroundGeolocationAppDelegate` handling `launchOptions[.location]`.

Code on this path must not assume `appContext.reactContext`, an Activity, or an event
sink exists. `TrackingController.eventSink` is nullable for this reason — check it.

### 5. Events are persisted before they are emitted

A location is written to SQLite and only then sent to JS. If JS is absent, the record is
still queued and will sync. Never make persistence conditional on a listener existing.

## Layout

```
src/                     TypeScript — the only layer apps import
  types.ts               Config, Location, Geofence, event payloads
  index.ts               BackgroundGeolocation facade
  BackgroundGeolocationModule.ts   requireNativeModule binding

android/src/main/java/expo/modules/backgroundgeolocation/
  BackgroundGeolocationModule.kt   Expo DSL façade. No logic.
  TrackingController.kt            Process-wide orchestrator (object/singleton)
  MotionStateMachine.kt            ★ core algorithm. Pure, JVM-testable
  TrackingService.kt               Foreground service + notification
  LocationEngine.kt                FusedLocationProvider + activity transitions
  GeofenceEngine.kt                GeofencingClient
  LocationStore.kt                 SQLite: queue + geofence registry
  SyncWorker.kt                    WorkManager HTTP upload
  TransitionReceiver.kt            Geofence/activity broadcasts (wake path)
  BootReceiver.kt                  startOnBoot
  HeadlessDispatcher.kt            Android headless JS (implemented, device-unverified)
  Config.kt, Serialization.kt

ios/
  BackgroundGeolocationModule.swift        Expo DSL façade. No logic.
  TrackingController.swift                 Process-wide orchestrator (singleton)
  MotionStateMachine.swift                 ★ twin of the Kotlin one
  LocationEngine.swift                     CLLocationManager + CMMotionActivityManager
  GeofenceEngine.swift                     Region monitoring
  LocationStore.swift                      SQLite: queue + geofence registry
  SyncService.swift                        URLSession upload
  BackgroundGeolocationAppDelegate.swift   background-relaunch entry point
  Config.swift, Serialization.swift

plugin/src/            Expo config plugin (AndroidManifest, Info.plist)
docs/                  Architecture, module reference, parity, compliance
diagrams/              .drawio source for every diagram in docs/
example/               Dev-build harness for on-device testing
```

## Commands

```sh
npm install                 # root deps
npm run typecheck           # tsc --noEmit on src/ and plugin/
npm run build               # expo-module build (needs expo-module-scripts)
npm run build:plugin        # tsc --build plugin

cd example && npm install
npx expo run:android        # first real Kotlin compile
npx expo run:ios            # first real Swift compile
```

There is no Android SDK or Xcode in every environment this repo is worked on from. If
the native toolchain is unavailable, say so rather than claiming a build passed.

## Roadmap, in priority order

### 1. Rewrite the iOS layer onto the modern CoreLocation API — 🟡 CODE-COMPLETE, device-UNVERIFIED

**Status (2026-12-11): all four slices are written and compile on the simulator; what's left is a
physical-iPhone verification pass (`TODO(live-verify)`).** See the status section above and
`docs/roadmap.md` M1. The design below is now implemented, not planned — the Legacy
`CLLocationManager` path is kept as the iOS 15–16 fallback and the modern tier is wired behind
`#available`.

The original iOS implementation used `CLLocationManager` + `startUpdatingLocation` +
`CLCircularRegion`. That is the iOS 15-era approach. Apple has since moved most of this
into the platform:

- `CLLocationUpdate.liveUpdates` (iOS 17+) pauses itself while stationary and resumes on
  its own, and can relaunch a terminated app in the background when updates are ready.
  This overlaps heavily with our stationary-geofence trick — and the OS does it better,
  because it has sensor data we do not.
- `CLBackgroundActivitySession` (iOS 17+) is the WWDC-recommended way to keep background
  location running with `liveUpdates`.
- `CLServiceSession` (iOS 18+) is the authorization mechanism; `always` requires holding
  one, and **it can only be started while the app is in the foreground**.
- `CLMonitor` replaces `CLCircularRegion` monitoring.

Target shape: tier by deployment target, keep the existing `CLLocationManager` path as the
iOS 15–16 fallback. On iOS 17+ the state machine demotes from *hardware controller* to
*policy* (elastic distanceFilter, odometer, persistence, sync). See
`docs/architecture.md` and `diagrams/` page "iOS tiered strategy".

`CLMonitor` gotchas to respect: 20-region cap with `unmonitored` events past it; keep one
long-lived named monitor (recreating the same name too soon crashes with "Monitor named …
is already in use"); subscribe to `CLMonitor.events` exactly once per instance; expect
3–5 minute notification latency, and worse on the simulator.

### 2. Geofence paging ("infinite geofencing")

The largest missing feature, and the main reason people pay for the commercial SDK. Both
platforms cap monitored regions — iOS 20, Android 100 — but an app may want thousands.

Design: keep every geofence in SQLite; monitor the N nearest plus one large "proximity"
fence enclosing them; on exiting the proximity fence, re-page to the new nearest N and
emit `geofenceschange` with the on/off split. `TODO(paging)` markers are already in
`GeofenceEngine.kt` and `GeofenceEngine.swift` at the right spot.

### 3. Android headless JS — IMPLEMENTED, device-UNVERIFIED

`HeadlessDispatcher.kt` boots the app's React runtime with no Activity via expo-modules-core's
`AppLoaderProvider` (the `react-native-headless` loader, as `expo-task-manager`'s `TaskService`
does) and runs the task through RN's public `HeadlessJsTaskContext`, with no reflection. Events are
persisted and sync regardless, so no data is lost whether or not a task is registered. Both hazards
below are settled in code: `getLoader()` returning null degrades to a log, and `invalidateApp` only
tears down the shared ReactHost when no Activity owns it (`RNHeadlessAppLoader` guards on
`lifecycleState == BEFORE_CREATE`). What remains is a physical-device run (`TODO(headless-verify)`):
it compiles but has not been exercised on hardware.

The two hazards, for reference, settled against the installed expo-modules-core version:
`AppLoaderProvider.getLoader()` can return null (it logs and swallows the cause), and
`invalidateApp` can tear down a shared ReactHost while JS is still live.

### 4. Cheap parity wins

See `docs/parity.md`. Roughly 18 config options are a few lines each —
`desiredOdometerAccuracy`, `stopAfterElapsedMinutes`, `stopOnStationary`, `authorization`
(JWT refresh), `locationTemplate`, `persistMode`, `speedJumpFilter`,
`disableAutoSyncOnCellular`, `triggerActivities`, and similar. Batch them.

### 5. Deferred

`watchPosition` (stub), GMS-free Android `LocationManager` fallback, iOS background
`URLSession`, built-in logger with `getLog`/`uploadLog`.

## Anti-goals — do not implement these

Documented in full in `docs/parity.md`. Summary:

- **`preventSuspend`** (iOS) — keeping the app alive by abusing a heartbeat. Works against
  the platform, drains battery, and is the kind of thing App Review looks for. Deliberately
  absent; say so in docs rather than quietly omitting it.
- **`forceReloadOnLocationChange` / `OnMotionChange` / `OnGeofence` / `OnBoot` /
  `OnHeartbeat` / `OnSchedule`** (Android) — relaunching the app on each event. Largely
  blocked by background-activity-launch restrictions and unpredictable on Chinese OEM ROMs.
  Headless tasks cover the need.
- **`locationAuthorizationAlert`** (iOS) — a library should not build UI. Expose
  `providerchange` and let the app decide.
- **Transistorsoft demo-server / `transistorAuthorizationToken`** — tied to their
  infrastructure.

## Platform compliance is part of the API surface

Full checklist in `docs/platform-compliance.md`. Two consequences for code:

- `requestPermission()` must support a **prominent disclosure before the runtime prompt**,
  because Google Play requires the disclosure to appear in normal use, before the location
  permission prompt, containing the word "location" plus one of "background" / "when the
  app is closed" / "always in use" / "when the app is not in use".
- The config plugin must make it easy to **not** declare `ACCESS_BACKGROUND_LOCATION`
  (`enableBackgroundLocation: false`). Play rejects background location for features that
  a foreground service could serve, so foreground-service-only must be a documented
  first-class path, not a hidden flag.

Background modes are opt-in for the same reason: there are credible reports that adding
`BGProcessingTask` destabilised `CLServiceSession(.always)` delivery on iOS 18. Do not
enable `fetch`/`processing` by default, and re-measure location delivery after any change
to the background-mode set.

## Conventions

- Kotlin and Swift: explain *why*, not *what*, in comments. The non-obvious platform
  constraints are the valuable part; `// increment counter` is not.
- Every unimplemented path carries a `TODO(topic):` marker with enough context to act on,
  and the corresponding doc entry says it is unimplemented. No silent stubs.
- TypeScript is `strict`. No `any` in the public surface.
- Config options are additive and persisted; adding one means touching `types.ts`,
  `Config.kt`, `Config.swift` and `docs/parity.md`.
- Diagrams live in `diagrams/*.drawio` (draw.io / diagrams.net, multi-page). Edit the
  `.drawio`, do not hand-edit exported images.
