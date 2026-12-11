# expo-background-geolocation example app

> 🌐 **English** · [Tiếng Việt](README.vi.md)

Demo app for the `expo-background-geolocation` package. It imports the package source from `../src`,
so a change to the library shows up after a reload with no build step. Package usage is documented in
the [root README](../README.md) and the [integration guide](../docs/integration.md).

The app exercises the whole public surface on one screen: start/stop, `changePace`,
`getCurrentPosition`, adding and clearing geofences, the odometer, and the SQLite queue with manual
sync — with a live event log and a registered Android headless task.

> **This cannot run in Expo Go.** The module has native code, so a development build is required.

## Running the app

Run `npm install` **in the repository root**, not in `example/`. The example uses the root
`node_modules` and resolves the package from `../src` (see `metro.config.js`). A second copy of react
or react-native causes hard-to-trace errors.

```bash
npm install            # in the repository root — also installs the pre-commit hook
cd example
npx expo run:android   # first real Kotlin compile; builds and installs a dev build
npx expo run:ios       # first real Swift compile (needs a Mac)
```

After the dev build is installed once, `npm run example` (from the root) or `npx expo start
--dev-client` (from `example/`) starts Metro for subsequent JS reloads.

For a **physical device** — including iOS with a free Apple ID (no paid program), enabling Developer
Mode, signing, and reading results from the SQLite queue — see
[`docs/running-on-device.md`](../docs/running-on-device.md).

Type checking without a device:

```bash
npm run typecheck      # from the root: package, plugin and example
```

## What to exercise, in order

The home screen has the controls; the event log at the bottom shows what the native layer reports.

1. **Start** → accept the permission prompts (foreground, then background on Android 10+) → walk and
   confirm `location` events, with the odometer climbing.
2. Stand still for `stopTimeout` minutes (5 in this app) → confirm `motionchange STATIONARY` and that
   `location` events **stop entirely** (the GPS is off — this is the battery win).
3. Walk past `stationaryRadius` (150 m) → confirm it wakes back to `MOVING`.
4. **Add geofence here**, walk out and back in → confirm `geofence EXIT` / `ENTER`.
5. **Sync now** with a `url` configured → confirm an `http` event and the queued count dropping.
6. Background the app and repeat 1–3.
7. Android: `adb shell am kill vn.meohamhoc.bglocation`, then walk — the stationary geofence should start
   the process again (events are persisted and will sync regardless; the headless callback is a work
   in progress).
8. iOS: force-quit from the app switcher and walk 1 km — see the
   [force-quit caveat](../README.md#the-ios-force-quit-problem) before expecting anything here.

## Configuration

The config passed to `ready()` lives in [`App.tsx`](App.tsx):

```ts
await BackgroundGeolocation.ready({
  desiredAccuracy: -1, // High
  distanceFilter: 10,
  stopTimeout: 5,
  stationaryRadius: 150,
  stopOnTerminate: false,
  startOnBoot: true,
  debug: true,
  logLevel: 4,
  notification: { title: 'Example tracking', text: 'Recording your route' },
});
```

To watch uploads, add a `url` (and optionally `autoSync: true`) pointing at an endpoint that accepts
`POST` with a JSON body, then use **Sync now**. The full option list is in
[`docs/parity.md`](../docs/parity.md).

The iOS permission strings and the plugin config are in [`app.json`](app.json).

## Project structure

```
example/
  index.ts          entry: registerRootComponent(App), imports ./headlessTask first
  headlessTask.ts   BackgroundGeolocation.registerHeadlessTask (Android, module scope)
  App.tsx           the single demo screen: controls, stats, event log
  app.json          Expo config + the expo-background-geolocation plugin and iOS permission strings
  metro.config.js   resolves `expo-background-geolocation` to ../src and shares the root node_modules
  babel.config.js   babel-preset-expo
  tsconfig.json     extends expo/tsconfig.base, maps the package to ../src/index.ts
```

## Versions

Expo SDK 58, React Native 0.88, React 19.3. After changing the SDK version, run
`cd example && npx expo install --fix` to align native module versions with the SDK.

## Verification status

- `npm run typecheck` passes for the package, the plugin and this app.
- **Not built or run on a device yet.** The Kotlin and Swift have never been through a compiler;
  expect native compile errors on the first `expo run:android` / `expo run:ios`. Fixing them is the
  point of the first build pass — see the [README build status](../README.md).
