# Changelog

All notable changes to this package are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Until 1.0.0, a minor version (0.x.0) may contain breaking
changes; they are listed under **Breaking**.

This package has **not been published to npm**. It is a scaffold: the TypeScript layer compiles, but
the native layers have not yet been built or run on a device (see the README). Nothing here claims to
work on a device until a changelog entry says it was verified there.

## [Unreleased]

### Added

- Project tooling matching the `expo-*` house style: ESLint (flat config, `eslint-config-expo` +
  type-aware rules), Prettier, a Husky pre-commit hook running `lint-staged` and the typecheck, and
  the `check` / `lint` / `format` / `typecheck` scripts.
- A runnable example app under `example/` (workspace-wired to the package source) that exercises
  start/stop, `changePace`, `getCurrentPosition`, geofences, the odometer and sync, with an on-screen
  event log and a headless-task registration.
- Contributor docs: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub issue and pull
  request templates, and a CI workflow (`typecheck`, lint, format check, package build).
- Vietnamese translations of the README and every document under `docs/`, alongside the English
  originals (`<name>.vi.md`).

### Changed

- The JS build now uses plain `tsc` (`tsconfig.build.json`) instead of `expo-module-scripts`, and the
  package exposes its source through the `react-native` / `source` export conditions so the example
  runs against `src/` with no build step.

## Scaffold — initial commit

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

[Unreleased]: https://github.com/anhtuank7c/expo-background-geolocation/commits/main
