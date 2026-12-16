# Changelog

All notable changes to this package are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Until 1.0.0, a minor version (0.x.0) may contain breaking
changes; they are listed under **Breaking**.

Each entry states what was verified **on a device**, what is **unit-tested only**, and what is **not
yet verified**. Nothing is described as working beyond where it has actually been run. See the
README's build-status table for the current picture.

## [Unreleased]

### Added

- Android headless JS: `HeadlessDispatcher` now boots a JS runtime with no Activity through
  expo-modules-core's `AppLoaderProvider` (the `react-native-headless` loader) and runs the
  `registerHeadlessTask` callback via React Native's public `HeadlessJsTaskContext`, so events the OS
  delivers while the app has no live React context reach JS. Both known hazards are handled (a null
  loader degrades to a log; the shared `ReactHost` is torn down only when no Activity owns it).
  Implemented and compiles; not yet verified on a device (`TODO(headless-verify)`). Events are
  persisted and sync regardless, so this adds the callback without changing the data path.

### Documentation

- Embedded the rendered architecture and flow diagrams in the docs and the website. The seven
  `.drawio` pages are exported to PNG and shown inline where each was previously only named, in both
  English and Vietnamese (#82).
- Removed em-dashes and other non-ASCII punctuation from the diagram generator so the diagrams match
  the plain-ASCII style of the rest of the docs. Regenerated the `.drawio` and the exported PNGs (#83).

These are documentation-only changes and do not affect the published package: `docs/`, `diagrams/` and
`website/` are not part of the npm tarball.

## [0.1.1] - 2026-12-16

First npm release. The TypeScript, Kotlin and Swift layers compile, and the core tracking path has
run on real hardware. This is an early release: read the verification notes, as several paths are
still unverified or unimplemented.

### Added

- Public tracking API: `ready` / `start` / `stop` / `changePace` / `getCurrentPosition`, persisted
  config, the SQLite location queue, odometer, geofencing, and HTTP batch sync (`src/types.ts`).
- Motion state machine as line-for-line Android/iOS twins, with motion-based stop detection and an
  elastic distance filter; pure and unit-tested off-device.
- Android runtime: foreground service plus notification, FusedLocationProvider, activity-transition
  and geofence wake receivers, `WorkManager` HTTP sync, a battery-optimization and OEM auto-start
  flow (`requestIgnoreBatteryOptimizations`, `openSettings('autostart')`, `isAutoStartEnabled`), and
  an `event` audit column on persisted rows.
- iOS modern tier (17/18+): `CLLocationUpdate.liveUpdates` with `CLBackgroundActivitySession` and
  `CLServiceSession(.always)`, and `CLMonitor` region monitoring, behind `#available`, with the
  legacy `CLLocationManager` path kept as the iOS 15 and 16 fallback.
- Config plugin for AndroidManifest and Info.plist permissions and background modes, including a
  first-class foreground-service-only path (`enableBackgroundLocation: false`).
- Location simulation as a testing aid: `startSimulation(route, options?)` and `stopSimulation()`
  replay a route through the real pipeline with fixes tagged `mock: true`; `parseGpx(xml)` loads your
  own GPX route; `SIMULATION_SPEED_PRESETS` gives per travel-mode speeds; and `useRecordedTime` with
  `timeScale` replays a GPX track at its recorded pace.
- Project tooling in the `expo-*` house style (ESLint, Prettier, Husky, the `check` scripts), a
  runnable `example/` app, contributor docs, a CI workflow, and Vietnamese translations of the README
  and every `docs/` page.

### Verified on device

- Android (Redmi Note 8 Pro, API 30, MIUI): foreground and background delivery while moving (including
  with no Doze whitelist and OEM auto-start off), motion stop-detection, foreground-service survival
  through forced deep Doze, and, with a battery-optimization exemption, the stationary wake path and
  user-geofence boundary crossing (A/B verified; without the exemption the wake path does not fire on
  this OEM). The `event` audit rows and the SQLite migrations. HTTP batch sync end to end into a live
  server (which required keeping the R8 `InputMerger`). The route simulator and travel-mode speeds,
  by replaying routes into a live server (for example a 14.6 km GPX route at 11 m/s).
- iOS (iPhone 12 Pro Max, iOS 27): modern-tier background delivery, self-pause and self-resume while
  stationary, persistence with no JS alive, `CLMonitor` ENTER and EXIT, and the `stop()` teardown that
  releases the background session and clears monitors.

### Unit-tested only (no device)

- The motion state machine's decisions, the odometer and `speedJumpFilter` maths, and the simulator
  geometry including recorded-time interpolation (`SimulatedTrack`), on the JVM; plus `parseGpx`.

### Not yet verified

- iOS HTTP sync (`SyncService.swift`), the GPX file-pick and recorded-time replay on a device (the
  parser and the timed engine are unit-tested, and the points-to-pipeline path is device-verified),
  and a genuine iOS OS-relaunch after the app is terminated.

### Unimplemented (documented, marked `TODO`)

- Android headless JS (`HeadlessDispatcher` is a stub; events still persist and sync regardless),
  geofence paging ("infinite geofencing"), `watchPosition`, and a GMS-free Android fallback. Surviving
  force-quit is out of scope by design (see `docs/platform-compliance.md`).

### Changed

- The JS build uses plain `tsc` (`tsconfig.build.json`) instead of `expo-module-scripts`, and the
  package exposes its source through the `react-native` and `source` export conditions so the example
  runs against `src/` with no build step.

## Scaffold: initial commit

The architecture and the core algorithm, written out but never compiled:

- Two-state motion machine (`MotionStateMachine.{kt,swift}`, twins) with stop detection and an elastic
  distance filter.
- Android foreground service, persistent notification, FusedLocationProvider + activity transitions,
  GeofencingClient, a SQLite upload queue with claim/release semantics, and `WorkManager` sync.
- iOS `CLLocationManager` + `CLCircularRegion` stationary region with significant-change backstop,
  `CMMotionActivityManager`, region monitoring, `URLSession` sync, and a background-relaunch delegate.
- TypeScript public API (`src/`), the Expo config plugin (`plugin/`), and the architecture docs and
  diagrams.
- Unimplemented paths are marked with `TODO(topic):` at the site and listed in `docs/`: Android
  headless dispatch, geofence paging, `watchPosition`, GMS-free Android, iOS background `URLSession`.

[Unreleased]: https://github.com/anhtuank7c/expo-background-geolocation/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/anhtuank7c/expo-background-geolocation/releases/tag/v0.1.1
