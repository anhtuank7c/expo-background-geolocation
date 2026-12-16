# Plan & roadmap: expo-background-geolocation

> **English** and [Tiếng Việt](roadmap.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

## Status at a glance

Legend: Done, In progress, Not started. **Update this table in the same PR as the work**
(see [Working conventions](#working-conventions)); the per-milestone sections below hold the detail.

| Milestone | Status | Notes |
|---|---|---|
| Phase 0: prerequisites | Done | TS compiles; Android builds + runs on a real device; iOS builds + runs on a simulator; `example/` runs; JVM unit-test harness for `MotionStateMachine` now in place (`:expo-background-geolocation:testDebugUnitTest`) |
| M1: Tiered iOS rewrite (modern CoreLocation) | In progress | Sliced into 4 PRs. **1a** (Done): `onPlatformStationary()` twin input + Kotlin unit-test harness (9 tests green). **1b** (Done): `LocationDriver`/`RegionMonitor` seam: controller drives effects through protocols; `LocationEngine`/`GeofenceEngine` are the Legacy conformers. **2a** (In progress; compiles on sim, **UNVERIFIED on device**): `LiveUpdatesDriver` (`CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession`) + iOS-17 tiering. Machine demoted to policy via `platformManagesMotion` (twin flag), `onPlatformStationary` wired to the platform's pause/resume, `apply()` ignores hardware effects on the managed tier. **2b** (In progress; compiles on sim, **UNVERIFIED on device**): `CLMonitorRegionMonitor`, user geofences on `CLMonitor` for iOS 17+ (one long-lived named monitor, single `events` subscription guarded against actor-reentrant creation, 20-region cap → `.unmonitored` logged, per-fence entry/exit filtering since `CLMonitor` has none); boundaries delivered via `RegionMonitorDelegate`. Geofence add/remove moved out of the module façade into `TrackingController` (invariant #1) so it always routes through the tiered monitor. **4** (Done) docs/diagram: `architecture.md` iOS section rewritten from "planned" to implemented-but-UNVERIFIED (seam, per-tier conformers, honesty status), `parity.md` iOS-tier callout (modern-tier option semantics + unverified), diagram page 4 "iOS tiered strategy" regenerated (conformer names, slice-3 gaps, twin input), EN + VI. **3a** (In progress; compiles on sim, **UNVERIFIED on device**): background relaunch now first-class. `resumeAfterRelaunch()` rebuilds the `liveUpdates` loop + `CLBackgroundActivitySession` + (iOS 18+) `CLServiceSession(.always)` from `didFinishLaunching`, before JS; `LiveUpdatesDriver` holds the service session for the whole session (`TODO(live-relaunch)` resolved). **3b** (In progress; compiles on sim, **UNVERIFIED on device**): `TrackingController` + its three callback protocols (`LocationDriverDelegate`, `RegionMonitorDelegate`, `LocationEngine.Listener`) are `@MainActor`, so the "everything on main" invariant is compiler-enforced. Off-actor boundaries (CoreLocation delivery, the `CLMonitor`/liveUpdates hops, the ticker, the URLSession sync callbacks) reach it via `MainActor.assumeIsolated` / `Task { @MainActor }`, and the Expo façade hops with `await MainActor.run`; `Config.load()` now overlays persisted keys onto a default instead of failing the whole decode on a missing field (migration robustness). All of M1 now compiles; what remains is hardware. Also resolves `TODO(oem-wake)`. **Partial physical-iPhone verification (2026-12-16, 12 Pro Max, iOS 27.2):** the modern tier has now run on a real device. **stop/teardown** (Verified): `stop()` releases the `liveUpdates` loop, `CLBackgroundActivitySession`, `CLServiceSession` and the `CLMonitor` (via `RegionMonitor.teardown()`), so the location indicator goes dark and iOS stops relaunching a force-quit app. **`CLMonitor` boundary EXIT** (Verified) fires on device (background ENTER → dwell → EXIT → re-ENTER). **`CMMotionActivityManager → onActivity` delivery** (Verified). Still Not started on device: self-pause/resume, background/suspended `liveUpdates` *delivery*, the iOS 18 `CLServiceSession(.always)`, and a genuine OS relaunch during an active tracked session (`TODO(live-verify)`) |
| M2: Geofence paging ("infinite geofencing") | In progress (landed, device-UNVERIFIED) | Sliced into 2 PRs. **1** (Done): `GeofencePager`, pure twin decision layer (nearest-N + auto-sized proximity fence + on/off diff), 7 JVM tests. **2** (Done): wired into both `TrackingController`s: `repageGeofences()` registers the paged set, proximity-fence exit re-pages (no JS, invariant #4), emits `geofenceschange`; monitored-id set persisted (SharedPreferences/UserDefaults) to survive process death; geofence add/remove routed through the controller (invariant #1); legacy iOS `GeofenceEngine.sync` now reconciles to match the CLMonitor tier. Compile-verified both platforms. `geofenceProximityRadius` knob intentionally **not** exposed: the radius is computed to the nearest unmonitored fence's edge (a stronger guarantee than a fixed radius). De-risked since: the `CLMonitor` boundary path itself now fires on a physical iPhone (EXIT verified 2026-12-16, see M1). Left: a ~500-fence walk-out on hardware to exercise the re-paging specifically (`TODO(paging-verify)`); the proximity-exit wake still shares the OEM-suppression / 3-5 min region-latency risk of the rest of the geofence path |
| M3: Android headless JS | Code complete, device-unverified | `HeadlessDispatcher` implemented via `AppLoaderProvider`; `TODO(headless-verify)` |
| M4: Cheap parity wins | In progress | Done: `isAutoStartEnabled()`; activitychange de-dup (events + audit rows); geofence monitoring pauses on `stop()`. Left: ~18 config options, `requestPermission` disclosure step, `enableBackgroundLocation:false` primary-path docs, speed-jump filter (`TODO(speed-jump)` ×2) |
| M5: Live tracking display | Library API: not started. Reference impl in examples: done | 3-tier design captured. The library notification-template / UI extension-point API is still not built, but a working reference now lives in `examples/food-delivery/app`: an iOS Live Activity (ActivityKit) and an Android 16 Live Update (ProgressStyle), driven off the active delivery (`modules/live-activity`, `modules/live-update`, `services/liveActivity.ts`). iOS Live Activity exercised on device; the Android Live Update needs Android 16 (no-ops on older devices) |
| M6: Deferred | Not planned | `watchPosition`, GMS-free fallback, iOS background `URLSession`, logger |

**Verification gaps** (not milestones, honesty-tracked, see [CLAUDE.md status](../CLAUDE.md)):

- In progress: iOS on a **physical iPhone**. First runs done (12 Pro Max, iOS 27.2). Verified: stop/teardown, `CLMonitor` EXIT, `onActivity` delivery (below). Still open: foreground/background/suspended `liveUpdates` *delivery* confirmed from SQLite rows
- In progress: iOS 17+ `liveUpdates` path (slice 2a). Ran on a device (the example apps start it on a real iPhone), but self-pause/resume and background/suspended *delivery* are not yet confirmed from persisted fixes, and a genuine OS relaunch during an active tracked session is still unobserved (`TODO(live-verify)`)
- Verified: iOS 17+ `CLMonitor` region monitoring (slice 2b). **boundary EXIT verified on a physical iPhone** (2026-12-16): background ENTER → multi-hour dwell → EXIT → re-ENTER, persisted. (The ~500-fence re-paging walk-out is still pending, see M2.)
- Verified: iOS `CMMotionActivityManager → onActivity` **delivery**, verified on a physical iPhone (CoreMotion is unavailable on the simulator); it was flapping enough to motivate the activitychange de-dup
- Verified: **HTTP batch sync (Android)** end to end, device-verified (2026-12-16): the library's queue → `SyncWorker` → `POST` path drove `insertLocation`-seeded rows to a live HTTP server, the 2xx drained the queue, and an empty-queue `sync()` was a correct no-op. Required a real fix: R8 full mode stripped WorkManager's `OverwritingInputMerger`, failing every job before `doWork()`; the consumer ProGuard rules now keep every `InputMerger`. **iOS** HTTP sync (`SyncService.swift`) is still unverified

> Not on the numbered roadmap but **done + verified**: the `event` audit rows (`motionchange`/`geofence`/`activitychange`) and the battery-optimization / OEM auto-start reliability flow. See the CLAUDE.md status table.

### Verifying iOS on a physical device with a *free* Apple ID

A paid Apple Developer Program membership ($99/yr) is **not** required to close the iOS
verification gaps above. A free Apple ID + Xcode "personal team" provisioning can deploy to your
own iPhone, and it is enough for everything that needs verifying here, because background location
rides on an `Info.plist` background mode (which the config plugin already sets) plus a runtime
permission, **not** on a paid entitlement.

What a free account gates: Push Notifications, App Groups, iCloud, Associated Domains, and the
location **push** service extension (`CLLocationPushServiceExtension`). Only the last matters to us,
and it backs the **force-quit** survival route, which is an explicit anti-goal (see `parity.md`), so
nothing on the slice-2/3 verification list is blocked. `liveUpdates`, `CLBackgroundActivitySession`,
`CLServiceSession(.always)`, `CLMonitor` geofencing and OS background-relaunch all sign and run.

Steps (this repo's `example/` dev-build harness):

1. Add your Apple ID in Xcode → Settings → Accounts (free; no enrollment).
2. Open `example/ios/bggeoexample.xcworkspace`, select the `bggeoexample` target →
   Signing & Capabilities → "Automatically manage signing" → Team = *(Your Name) (Personal Team)*.
   Xcode may need to make the bundle id unique.
3. From `example/`: `npx expo run:ios --device`, then pick the physical device.
4. On the phone: Settings → General → VPN & Device Management → trust the developer certificate.

Caveats that matter for these specific tests:

- **7-day expiry.** Free provisioning profiles stop launching the app after 7 days. Fine for a test
  session; not for a multi-week unattended soak.
- **Unplug before testing relaunch.** The Xcode debugger keeps the app alive and masks the real
  suspend → terminate → OS-relaunch behaviour (`TODO(live-verify)`). Launch from the home screen,
  unplug, and let it background/suspend naturally.
- **Read results from SQLite, not the UI**: same method used on Android. Pull the app container via
  Xcode → Window → Devices and Simulators → your device → the app → "Download Container", and inspect
  the `location` rows (`event`, `geofence_*`, `is_moving`, timestamps). Live logs via Console.app,
  filtered to the app.

This is what flips the `parity.md` OS-terminate/boot row from In progress to Verified.

## Context

The repo has been pushed to `anhtuank7c/expo-background-geolocation` (private). The 7 pages of
`docs/expo-background-geolocation.drawio` describe the target architecture: 6 layers, the twin
state machines, the Android wake path, the iOS tiered strategy, claim/release sync, geofence paging
and the permission order. The existing code is a scaffold that has **never been compiled**. As agreed,
this plan **follows the roadmap order in CLAUDE.md**: rewrite iOS onto the modern CoreLocation APIs
first, then geofence paging, Android headless and the parity options. Phase 0 only does what is
*strictly required* to build and test anything.

Environment checked:
- This machine (Windows) has Android SDK 33/36/37 and Android Studio's JBR, so **Android can be built here**.
- iOS: **built and tested on the owner's own Mac**. Claude writes the code; the owner runs `expo run:ios` or
  `xcodebuild test` and sends back the logs.
- Real devices: both an iPhone and an Android phone are available.
- Current npm: `expo@58.1.1`, `expo-modules-core@58.2.1` (iOS floor **16.4**, Swift 6.0),
  `react-native@0.88.1`, `@expo/config-plugins@58`.

The code audit found these main issues, which are handled in the phases below:
- `package.json` pins `expo-modules-core ^2.5.0`, which is the wrong major.
- `example/` has no `package.json`, so it cannot run.
- The plugin always adds the `fetch` UIBackgroundMode, contradicting `docs/platform-compliance.md`.
- iOS has two fatal bugs:
  - (a) `TrackingController.swift:56` calls `machine.start()` after `restore(.moving)`, but `start()` is a
    no-op when state ≠ STOPPED, so **GPS does not restart after a relaunch**. Kotlin has the same guard.
  - (b) `Timer.scheduledTimer` is created on a queue with no run loop, so **the ticker and the
    getCurrentPosition timeout never fire**.
- `LocationStore.swift`:
  - `bindText` uses `SQLITE_STATIC` with a temporary pointer.
  - IN-lists are built by string concatenation, so geofence ids can inject SQL.
- `Config.swift`: decoding is all-or-nothing, so adding one field wipes the whole saved config.
- Twin drift:
  - Effect names differ: `SetStationaryGeofence` vs `setStationaryRegion`.
  - Swift lacks `intervalMs`.
  - `updateConfig` vs `update(config:)`.
  - Both twins call platform APIs to compute distance, so neither can be unit-tested as pure code.
- The podspec declares tvOS and still contains `REPLACE_ME`.
- `docs/` holds a second `.drawio` that has drifted from `diagrams/`, which is the source of truth.

---

## Phase 0: Prerequisites (≈1 pass)

Goal: `npm install`, typecheck, unit tests for both state machines, and an example app that runs on both platforms.

1. **Dependencies:**
   - `package.json`: `expo-modules-core` → `~58.2`, `expo-module-scripts` → latest, `@expo/config-plugins` → `~58`.
   - `plugin/src/*.ts` imports from `expo/config-plugins`, so no runtime dependency is needed.
   - Run `npm install`, `npm run typecheck`, `npm run build:plugin`.
   - Correct CLAUDE.md to match reality: the "compiles clean" line cannot currently be verified.
2. **A real example app:** add to `example/` a `package.json` (expo 58, `expo-background-geolocation: "file:.."`),
   `index.js`, `metro.config.js` (watchFolders = `..`, block duplicate react/react-native) and `tsconfig.json`.
   The README lists the correct run steps.
3. **Plugin compliance:** `withIos.ts` drops the default `fetch` and adds an opt-in `enableBackgroundFetch` option.
4. **Make the state machine actually pure (both twins, same commit):**
   - Move `distanceBetween` into a pure haversine function inside the machine file itself.
   - Move `Fix(from: CLLocation)` into an extension in `LocationEngine.swift`, so `MotionStateMachine.swift` only needs `import Foundation`.
   - Unify effect names: `SetStationaryGeofence` / `setStationaryGeofence`, `updateConfig`.
   - Add `intervalMs` to Swift.
   - Fix the resume bug: add a `resume()` input to the machine, called after `restore`. `resume()` re-emits the
     effects for the current state: MOVING gives `StartLocationUpdates`, STATIONARY gives `SetStationaryGeofence`.
     Do not loosen the `start()` guard.
5. **Shared parity tests:**
   - `test-fixtures/motion-scenarios.json` holds scenarios as input sequences (fix, tick, exit, activity) with the
     expected effect sequences.
   - Kotlin: JUnit tests in `android/src/test/...`, run with `./gradlew :expo-background-geolocation:testDebugUnitTest`
     from `example/android` on this machine.
   - Swift: `s.test_spec 'Tests'` in the podspec, run with `xcodebuild test` on the owner's Mac.
   - Both read the same fixture file, so **a drifting twin turns the tests red**.
   - This forces the first Android compile pass into Phase 0. Kotlin has to compile before the tests can run, so
     the predicted compile errors get fixed here:
     - `askForPermissionsWithPermissionsManager` takes a `Promise`, not a lambda.
     - `build.gradle` uses `plugins {}` and declares compileSdk.
6. **Podspec:** drop tvOS, `platform :ios, '16.4'` (Expo 58's floor), fill in homepage and source.
7. **Docs hygiene:**
   - Fold the two edge tweaks (`geoe13`, `geoe15`) from `docs/*.drawio` into `diagrams/*.drawio`, then delete the `docs/` copy.
   - Fix the overclaims in `architecture.md`:
     - "crash loses nothing and duplicates nothing": a crash after the POST but before the delete re-sends.
     - "costs almost nothing": not measured.
     - "correct for iOS 15".

**Phase 0 is done when:**
- `npm run typecheck` is clean.
- Kotlin unit tests are green on this machine.
- `example` reaches its screen on a real Android device.
- Swift tests are green and `expo run:ios` reaches its screen on the Mac. The owner has to run this.

---

## Milestone 1: Tiered iOS rewrite (roadmap #1)

Follows the "iOS tiered strategy" page. The real floor is **16.4**, which gives three tiers:

| Tier | Hardware control | Authorization | Regions | Stop detection owned by |
|---|---|---|---|---|
| 16.4-16.x | `CLLocationManager` (existing path, bugs fixed) | `requestAlwaysAuthorization` | `CLCircularRegion` | `MotionStateMachine` |
| 17 | `CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession` | implicit session | `CLMonitor` | the platform (machine acts as *policy*) |
| 18+ | as 17 | `CLServiceSession(.always)`, can only be created while the app is **in the foreground** | `CLMonitor` | the platform |

> **Validated by Expo's own `expo-location/next` (SDK 58).** Expo's new module is built on exactly
> this stack: `CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession`, `CLServiceSession(.always)`
> on iOS 18+, with significant-change relaunch only on its legacy `CLLocationManager` fallback. This
> independently confirms the tiering above. The one deliberate divergence: `expo-location/next`
> **discards** `CLLocationUpdate.isStationary` and leaves pause/resume wholly to the OS, whereas our
> `LiveUpdatesDriver` reads it and routes it through `onPlatformStationary` so `motionchange`, the
> odometer segment and the wake audit row survive. Their source is a maintained reference for slice 3.
> But note their background path creates `CLServiceSession(.always)` with **no foreground-start guard**;
> keep our discipline. Full cross-check in `architecture.md` → "iOS: the platform now does part of our job".

Design:
- **`ios/LocationDriver.swift`:** a protocol with `start(config)`, `stop()`, `requestSingleFix` and the `onFix` / `onStationaryHint` callbacks.
  - `LegacyLocationDriver`: split out of today's `LocationEngine.swift`.
  - `LiveUpdatesDriver` (`@available(iOS 17, *)`):
    - Runs one `Task` looping over `CLLocationUpdate.liveUpdates(liveConfig)`.
    - Holds a `CLBackgroundActivitySession` for the whole tracking session.
    - Maps `activityType` to `LiveConfiguration`.
    - Applies the elastic `distanceFilter` **in software** by dropping fixes closer than the effective filter, because liveUpdates has no distanceFilter.
- **`ios/RegionMonitor.swift`:** a protocol with `LegacyRegionMonitor` (`CLCircularRegion`) and `CLMonitorRegionMonitor`.
  - Exactly **one** monitor named `"expo-bg-geo"`, living for the whole process.
  - `for await` over `events` exactly once.
  - Treat `unmonitored` as the signal that the cap has been exceeded.
- **Twins:**
  - Add an `onPlatformStationary(isStationary:)` input to **both** machines. It lets the platform confirm that the
    device is stationary, in place of the `stopTimeout` countdown.
  - Android never calls this input; the KDoc says so explicitly.
  - It gets scenarios in the fixture.
- **`TrackingController.swift`:**
  - Picks the driver and monitor with `#available`.
  - On tier 17+, the controller ignores `StartLocationUpdates`/`StopLocationUpdates`/`SetStationaryGeofence`, because
    the platform pauses and resumes itself. It still executes `RecordLocation`, `EmitMotionChange` and the odometer,
    matching the note "Only the effect EXECUTION is tiered".
- **Relaunch:** `BackgroundGeolocationAppDelegate` rebuilds the following right inside `didFinishLaunching`:
  - the liveUpdates loop
  - `CLBackgroundActivitySession`
  - `CLServiceSession` (18+)
  - `CLMonitor`

  Apple requires these to be rebuilt early, without waiting for JS.
- **Threading:** the controller runs on `@MainActor`; timers run on the main run loop; `SyncService` no longer
  races on its `assertion` variable. This fixes bug (b).
- **Store and config:**
  - `SQLITE_TRANSIENT`.
  - IN-lists use `?` parameters.
  - `Config` decodes each field with `decodeIfPresent` and a default.
  - `merged(with:)` drops a wrongly typed key instead of the whole patch.
- **Docs:** update `docs/architecture.md`, page 4 "iOS tiered strategy" in `diagrams/*.drawio`, and `docs/parity.md`.

**Verification (run by the owner on the Mac and iPhone):**
- Swift unit tests and the parity fixture are green.
- Log the scenario: walk → stand still for 10 minutes → walk again, in both foreground and background.
- Relaunch after the system kills the app: use Xcode "Debug → Simulate Background Fetch" or kill it through memory
  pressure, **not** force-quit.
- Record which iOS versions were tried. On iOS 26, record the actual relaunch behaviour, per the warning on page 4.

---

## Milestone 2: Geofence paging (roadmap #2), both platforms (LANDED, device-UNVERIFIED)

Shipped across 2 PRs. What was built differs in two deliberate ways from the sketch below it:

- **`GeofencePager` (pure twin, PR 1):** `plan(all, lat, lon, capacity, previouslyMonitored)` ranks by Haversine
  and returns `{monitored, proximity?, turnedOn, turnedOff}`; `planWithoutLocation(...)` covers the
  pre-first-fix case. `N = cap − 2` (one slot each for the stationary and proximity fences): 18 on iOS, 98 on
  Android. Unit-tested on the JVM (`GeofencePagerTest`, 7 cases), device-independent like the state machine.
- **Controller wiring (PR 2):** `TrackingController.repageGeofences()` (both platforms) runs the pager, reconciles
  the OS monitor, persists the monitored-id set (SharedPreferences / UserDefaults), and emits
  `geofenceschange {on, off}`. Exiting the reserved proximity fence (`PROXIMITY_ID`) re-pages; that path runs with
  **no JS** (invariant #4): it reads SQLite + prefs + the triggering fix only. Geofence add/remove were moved out
  of the module façade into the controller (invariant #1) so every mutation re-pages.
- **Deviation 1: `geofenceProximityRadius` is not a config knob.** The proximity radius is computed to reach the
  near edge of the nearest *unmonitored* fence (floored at `MIN_PROXIMITY_RADIUS_M`), so the device cannot reach an
  unmonitored fence without first crossing the proximity fence. A fixed `geofenceProximityRadius` (the commercial
  default, 1000 m) would *break* that guarantee in dense sets: the device would enter an unmonitored fence while
  still inside the proximity fence. Exposing it later as an optional override is possible; the automatic sizing is
  the safe default and is why no new config option was added.
- **Deviation 2: no "N nearest" SQL query.** Ranking happens in the pure pager over `store.geofences()`, not via a
  bounding-box SQL query in `LocationStore`. Fine at the hundreds-of-fences scale; revisit if a user loads tens of
  thousands.
- **Reconcile asymmetry (documented in code):** Android re-pages *incrementally* (only newly-nearest fences are
  (re)registered) because `GeofencingClient` re-fires the initial-enter trigger on any re-registered fence. Both iOS
  tiers reconcile against the full list (re-adding a monitored region does not re-fire), so the controller drives iOS
  with one `sync(full)`. This required teaching the legacy `GeofenceEngine.sync` to reconcile, matching the
  CLMonitor tier.

**Still to verify (`TODO(paging-verify)`):** on a real device, load ~500 fences around the current location, walk
out of the proximity fence, and confirm `geofenceschange` plus ENTER/EXIT on the new fences. This shares the
OEM-broadcast-suppression and 3-5 min region-latency risk of the rest of the geofence/wake path. Do not call paging
working end-to-end until that run happens.

---

## Milestone 3: Android headless JS (roadmap #3)

**Status: code complete, device-unverified.** `HeadlessDispatcher.kt` boots the app's React runtime with no
Activity through expo-modules-core 58's `AppLoaderProvider` (the `react-native-headless` loader, as
`expo-task-manager` does it) and runs the task through React Native's public `HeadlessJsTaskContext`, with no
reflection. The two risks named below are settled in code:

- `getLoader()` returning null degrades to a log (the event is already persisted, so nothing is lost).
- `invalidateApp` only tears down the shared ReactHost when no Activity owns it (`RNHeadlessAppLoader` guards on
  `lifecycleState == BEFORE_CREATE`), and it is called only once no headless task remains.

- **Verification (`TODO(headless-verify)`):** kill the process, walk out of the stationary fence with
  `enableHeadless` set, and confirm the `registerHeadlessTask` callback runs (check logcat).

## Milestone 4: Cheap parity wins (roadmap #4)

Group the ~18 batchable options in `docs/parity.md` into 2-3 batches. Each option touches all four places: `types.ts`,
`Config.kt`, `Config.swift`, `parity.md`. Options that affect decisions get fixture tests. This milestone also
carries the compliance work:
- `requestPermission()` gets a disclosure step (`backgroundPermissionRationale`).
- The docs treat `enableBackgroundLocation: false` as the primary path.
- **Read the OEM auto-start state (reliability, Android): shipped.** `isAutoStartEnabled()` returns a
  tri-state (`enabled` / `disabled` / `unknown` for unsupported OEMs), reading MIUI's auto-start app-op
  (`10008`) by reflection so `openSettings('autostart')` is no longer fire-and-blind; it degrades to
  `unknown` on non-MIUI ROMs or a moved API rather than guessing. Device-verified on MIUI 12.5 (the
  `MODE_ALLOWED`/`MODE_IGNORED` mapping was A/B-checked on hardware). See `docs/integration.md` §7 and
  `docs/parity.md`.

## Milestone 5: Live tracking display (notification template + UI extension points)

Rich "live tracking" UI (a distance/duration ticker in the Android notification, an iOS Live Activity,
the Dynamic Island / Android 16 "Live Updates" chip) is **polish, not core**, and most of it is *app*
UI. The project stays UI-less (anti-goal: "a library should not build UI", same rule that refuses
`locationAuthorizationAlert`). So this milestone ships **mechanism, not policy**: the library owns only
the mandatory Android notification, and exposes the data + signals an app needs to build the rest itself.

Three tiers, each opt-in; the library never imports ActivityKit or ships a widget:

- **Tier 0: Baseline (library-owned).** The mandatory Android FGS notification gains a **template** with
  tokens (`{odometer}`, `{distance}`, `{speed}`, `{elapsed}`) so even the default shows live text. The
  plumbing is ~80% there: `TrackingService.buildNotification` already reads `config.notificationText`, and
  `updateNotification(context, isMoving)` already re-issues on motion change. What's missing is rendering
  the template against the live odometer, **throttled** (not every ~3 s fix: notification spam + battery).
  Batch with `locationTemplate` (roadmap #4, same machinery). iOS Tier 0 = nothing beyond the OS pill.
- **Tier 1: App-driven, foreground/alive (already supported).** The app subscribes to the existing
  `onLocation` / `onMotionChange` events and drives its **own** Live Activity (iOS) / promoted notification
  (Android). Nothing to build: just keep emitting good events.
- **Tier 2: App-driven, background/suspended (the piece that needs design).** A Live Activity / Live
  Update must update **when JS is dead**, but our events route through JS, which stops the instant the app
  suspends. The UI-free fix: emit a **native-side signal on the persistence step** (not the JS emit), so it
  also fires on the headless/wake path: invariants #4 (wake runs without JS) and #5 (persist before emit).
  - **iOS:** post a `NotificationCenter` notification (e.g. `.backgroundGeolocationDidUpdateLocation`) the
    app's ActivityKit code observes.
  - **Android:** fire a local broadcast, or let the app register a `NotificationContentProvider`-style
    interface the service calls when it rebuilds the notification; optional `requestPromotedOngoing` on
    API 36+ for the Live Updates status-bar chip (progressive enhancement, OEM-dependent).

Without Tier 2, "expose events and let them build it" is a trap that only works while the app is awake.
That native signal is the one thing we genuinely owe the app.

New/affected config: extend `NotificationConfig` (`template`, `promoteOngoing?`), touching `types.ts`,
`Config.kt`, `Config.swift`, `docs/parity.md`. **Verification** must include a *backgrounded* run: confirm
the Android notification text advances and the Tier 2 signal fires on the wake path with JS absent.

## Milestone 6: Deferred

`watchPosition`, iOS background `URLSession`, the logger. Not planned in detail yet.

**The GMS-free `LocationManager` fallback: LANDED (location only), device-UNVERIFIED.** A
`LocationProvider` interface (`GmsLocationProvider` / `AndroidLocationProvider`) now backs
continuous updates and single fixes, selected by the `locationProvider` config
(`'auto' | 'gms' | 'android'`, default `'auto'` = GMS-if-available-else-framework). The pure
selection (`LocationProvider.choose`) is JVM-tested; the framework `LocationManager` path compiles
and unit-tests pass but has **not run on a GMS-free device**. Still GMS-only, so unfinished for a
truly Play-Services-free device: **activity recognition** (no framework equivalent) and
**geofencing** (`GeofencingClient`, the stationary-wake mechanism), tracked by
`TODO(gms-free-geofence)`. `play-services-location` stays an `implementation` dep, so this is a
runtime switch, not yet a GMS-free binary, the same trade-off `expo-location/next` makes.

> **Validated by Expo's `expo-location/next` (SDK 58).** Its new module ships a pluggable Android
> `LocationProvider`: `.Gms()` (Play Services fused), `.Android()` (framework `LocationManager`, no
> Play Services) and `.Fallback([...])` (try in order), confirming both the demand and the shape of
> the no-Play-Services path, and a maintained reference for finishing the geofence/activity half.

**HTTP sync opt-out: `enableHttpSync` (`TODO(http-sync-optout)`).** Make the built-in uploader's
*declared surface* droppable for apps that only ever bring their own transport (drain the queue in JS;
see `architecture.md` "Core vs optional: the queue is the contract"). The uploader is already dormant
at runtime with no `url` configured, so this is about trimming the permission / dependency /
background-mode footprint a store reviewer sees, not about correctness. Two tiers, the same
binary-vs-runtime-switch trade-off as the GMS-free path above:

- **Tier A: declared-surface opt-out (achievable, ~1 plugin pass).** Add `enableHttpSync?: boolean`
  (default `true`) to `BackgroundGeolocationPluginProps` in `plugin/src/index.ts`, threaded into both
  sub-plugins:
  - Android (`withAndroid.ts`, `buildPermissions`): when `false`, omit `INTERNET` and
    `ACCESS_NETWORK_STATE` from the permission array (both are added unconditionally today).
  - iOS (`withIos.ts`): when `false`, force the `fetch` `UIBackgroundMode` off regardless of
    `enableBackgroundFetch` (same concern), and add nothing else. No plist usage-description is tied to
    upload. Precedence rule to document: `enableHttpSync: false` wins over `enableBackgroundFetch: true`.
  - The Kotlin/Swift uploader stays compiled in but is already a no-op without `url`, so this is zero
    runtime risk: it only shrinks what the app declares. Document in `modules.md` and `parity.md`.
  - Cost: trivial. Only subtlety is the iOS `enableBackgroundFetch` precedence above. Batch this with the
    Milestone 4 compliance work. It is the same "shrink the declared surface" theme as
    `enableBackgroundLocation: false`.

- **Tier B: true binary compile-out (deferred, larger).** Remove `SyncWorker.kt` + the `androidx.work`
  dependency and `SyncService.swift` from the build so the bytes are gone. Disproportionate in an Expo
  module, which is why it is deferred:
  - Android: a config plugin would have to exclude the source from `sourceSets` and make `androidx.work`
    conditional in `android/build.gradle`; WorkManager may also arrive transitively, so a clean removal is
    not guaranteed.
  - iOS: the podspec compiles every `ios/*.swift`; excluding one file per-app means rewriting the source
    list, and the call sites in `TrackingController` (`syncNow`, `SyncService.shared.sync`) must compile to
    no-ops behind a Swift compile-time flag (e.g. `-D BGGEO_NO_SYNC`).
  - This is the same trade-off the GMS-free `locationProvider` makes (runtime switch now, leaner binary
    deferred). Not worth doing until there is specific demand for a smaller binary, and ideally only after
    the uploader is verified end to end, so an unproven path is not compiled out and then wired back.

---

## Working conventions

- Each phase or milestone is one branch and one PR into `main`. Small commits. The twins always change in the same commit.
- Update the [Status at a glance](#status-at-a-glance) table in the same PR as the work it reflects.
- No line in the README or docs says "works" or "tested" until that platform has built and run on a real device.
  Each milestone updates the "Current status" table in CLAUDE.md to exactly what has been verified.
- iOS: Claude cannot compile it, so every Swift pass ends with a list of commands for the owner to run on the Mac,
  plus what to look for in the logs.

**Next step:** start Phase 0 on the `chore/phase-0-toolchain` branch.
