# expo-background-geolocation

> **English** and [Tiếng Việt](README.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

Battery-conscious background location tracking for Expo, built on **Expo Modules**
(Kotlin + Swift, no TurboModule codegen). MIT licensed, no proprietary binary
dependency.

Documentation and demos: **[anhtuank7c.github.io/expo-background-geolocation](https://anhtuank7c.github.io/expo-background-geolocation/)**

## Demo

<table>
<tr>
<td width="33%" align="center">
<img src="docs/demo/live-tracking.gif" alt="A live map following the driver marker as it moves, a trail drawing behind it" width="260" /><br/>
<sub>Live tracking: the food-delivery example driven by the built-in route simulator.</sub>
</td>
<td width="33%" align="center">
<img src="docs/demo/simulator.gif" alt="Picking a travel mode and starting a route in the example app" width="260" /><br/>
<sub>Pick a travel mode or load a GPX file. No walking needed.</sub>
</td>
<td width="33%" align="center">
<img src="docs/demo/reliability.gif" alt="Tapping the reliability buttons; the event log records the auto-start and battery-optimization state" width="260" /><br/>
<sub>Reading the OEM auto-start and Doze-exemption state into the audit log.</sub>
</td>
</tr>
</table>

These GIFs are real captures from an Android device. For exactly what has and has not been
verified on hardware, read the build-status table below and the
[status page](https://anhtuank7c.github.io/expo-background-geolocation/reference/status/).

## Build status: read this first

| | Status |
|---|---|
| TypeScript (`src/`, `plugin/`) | Compiles clean (`tsc`, strict) |
| Kotlin (`android/`) | Compiles (Gradle `assembleDebug`) |
| Swift (`ios/`) | Compiles (xcodebuild, Xcode 27.2) |
| On-device run | Partial. Android verified on a real device (API 30): foreground path, background delivery while moving (incl. no Doze whitelist / autostart off), stop-detection, deep-Doze FGS survival, and, **with a battery-optimization exemption**, the stationary **wake path** and **geofence boundary crossing** (A/B verified). Note: *without* the exemption the wake path does not fire on this OEM (MIUI). iOS foreground path on a simulator only |

The first build pass is done. On Android hardware and the iOS simulator, the
foreground path runs end to end: permission, `start`, a location fix, odometer,
then the SQLite queue, plus the Android foreground service, and `stop` cleanup. On the
Android device, **background delivery while moving** also ran, across two runs with the
app backgrounded and the screen off (measured by inspecting the SQLite rows): a
Doze-whitelisted run (289 fixes over 33 min) and a **realistic run with no Doze whitelist
and MIUI autostart off** (206 fixes over 36 min). In both, the process was never killed
and the foreground service stayed up. Also verified: motion-based **stop detection** (GPS
hardware switches off when stationary) and the foreground service **surviving forced deep
Doze**, and the **resume path** works end to end when triggered.

**The wake path needs a battery-optimization exemption on this OEM, and with one, it works.**
First run: with the app stationary, backgrounded and screen-off on MIUI *without* an exemption, a
real walk produced *no* geofence-exit or activity-transition, so tracking never resumed. That is the
classic reason background location "dies in the field" on Chinese OEM ROMs. The wake code was never the problem
(verified by review + a working `changePace` resume); the OS/OEM simply withholds the background wake
broadcasts from an unexempted app. An **A/B on the same device confirmed the cure**: with a
battery-optimization exemption applied, the identical walk woke the app (**95 background fixes vs zero
un-exempted**), and the **user-geofence EXIT/ENTER were recorded**. So this ships with a first-class
disable-battery-optimization / OEM auto-start flow (`requestIgnoreBatteryOptimizations()`,
`openSettings('autostart')`, plugin opt-in `enableBatteryOptimizationExemption`). The odometer still
over-counts at session start from stale cached fixes (no speed-jump filter yet).

**Still unverified / known-failing** (don't rely on these yet): **iOS background/suspended delivery**
(iOS has run on a simulator only, never a physical iPhone), **HTTP sync** (no server wired), and the
Android **boot/headless** path (`HeadlessDispatcher` is implemented but not yet verified on a device).
Location rows are tagged with an `event`
(`motionchange`/`activitychange`/`geofence`) so a background trace is auditable without a JS listener; all
three tags (and the SQLite migration for that column) are device-verified on Android, and the
`activitychange` row plus the migration are verified on the iOS **simulator** too. One caveat on iOS: the
delivery from `CMMotionActivityManager` to `onActivity` that produces that row **cannot** run on a simulator
(`isActivityAvailable()` is false there), so that half still needs a physical iPhone.

This is an early, pre-1.0 library. The Android tracking path is verified on real hardware, including
background delivery and, with a battery-optimization exemption, the geofence wake path. **iOS is mostly
verified on a simulator, with only the stop/teardown path exercised on a physical iPhone**, so treat the
rest of the iOS tier as unverified until it is driven on a device. The per-capability record of what has
and has not been driven is the
[status page](https://anhtuank7c.github.io/expo-background-geolocation/reference/status/). Prior art in
this space is littered with repos whose READMEs claim feature parity over code that was never driven;
this project's one real differentiator is not doing that.

## What works by design, and what doesn't

Implemented:

- Two-state motion machine with stop detection and an elastic distance filter
  ([docs/state-machine.md](docs/state-machine.md)): the core battery mechanism
- Android foreground service (`foregroundServiceType="location"`), persistent
  notification with a stop action
- iOS continuous updates + `CLCircularRegion` stationary region +
  significant-change backstop, with background relaunch handling via an
  `ExpoAppDelegateSubscriber`
- Activity recognition on both platforms (Play Services activity transitions /
  `CMMotionActivityManager`)
- SQLite upload queue with claim/release semantics so a crash mid-upload loses
  nothing, plus pruning by age and count
- HTTP sync: `WorkManager` on Android, `URLSession` + background-task assertion
  on iOS
- Geofencing API persisted across reboots
- Odometer with jitter rejection
- Two-step Android 10+ background-location permission flow
- Expo config plugin for both platforms, with opt-outs

Explicitly **not** done (each marked `TODO` at its site):

- **Android headless JS** (`HeadlessDispatcher.kt`): implemented via
  expo-modules-core's `AppLoaderProvider` and React Native's `HeadlessJsTaskContext`,
  so the `registerHeadlessTask` callback is wired. It compiles but has not been run
  on a device yet (`TODO(headless-verify)`); events persist and sync regardless.
- **Geofence paging**: Android monitors 100 regions, iOS only 20. Beyond that
  limit extra geofences are silently inactive (iOS logs a warning). Needs
  nearest-N monitoring re-evaluated on each `motionchange`.
- **`watchPosition`**: returns a stub; callers get the normal `location` stream.
- **GMS-free Android**: no `LocationManager` fallback for devices without Play
  Services.
- **iOS background `URLSession`**: uploads currently need the app to be awake.
- **Force-quit survival**: see below.

## Compared to Expo's `expo-location/next`

Since Expo SDK 58 the obvious question is *"why not just use Expo's own new location module?"*
The two sit at different levels of the stack. `expo-location/next` (beta) is a modern **platform
binding**: read a fix, watch while the app is open, receive background fixes via an
`expo-task-manager` task. This library is a **tracking product**: a motion model, a durable
queue and HTTP sync built on top of those same platform APIs.

| Capability | expo-background-geolocation (this) | `expo-location/next` |
|---|---|---|
| Motion stop-detection + odometer | Yes | No (coarse power *profiles* instead) |
| Geofencing (+ infinite paging) | Yes (device-unverified) | No |
| Durable SQLite queue + HTTP sync | Yes (sync server-unexercised) | No (persist it yourself) |
| Activity recognition + rich event set | Yes | No |
| Android provider choice (incl. no Play Services) | Yes, `locationProvider` (framework path device-unverified) | Yes, `LocationProvider` |
| iOS continuous path | `CLLocationManager` (16.x) then `liveUpdates` (17+, unverified) | `CLLocationUpdate.liveUpdates` (17+) |
| Reverse-geocode / geocode | No | Yes |
| Maturity | pre-1.0, mostly device-unverified | Expo core; beta, but broadly exercised |

Notably, `expo-location/next` already ships on `CLLocationUpdate.liveUpdates` (this library's
iOS roadmap #1) and a Play-Services-free Android `LocationProvider` (roadmap #5): independent
confirmation of both directions, and a maintained reference to read rather than invent.

**Rule of thumb:** need *"where is the user now / stream while the app is open / occasional
background fixes"*? Reach for `expo-location/next`: it is lighter and tracks the platform. Need
geofencing, an offline-durable queue, motion-aware battery savings, an odometer, or sync that
survives process death? That is this library's job.

Full option-by-option parity, including the commercial `react-native-background-geolocation`
SDK this project reimplements and how the iOS 17+ tier compares to `expo-location/next`'s
`liveUpdates` source, is in [`docs/parity.md`](docs/parity.md).

## The iOS force-quit problem

Apple documents relaunch of a terminated app only for the significant-change,
visits and region-monitoring services, and only with `Always` authorization.
As of iOS 26 there are credible developer reports that **this relaunch no longer
happens at all**, for significant-change and region monitoring alike.

Verify this on a real iOS 26 device before building anything on top of it. If it
holds, the only remaining route for force-quit delivery is a
`CLLocationPushServiceExtension` (a separate extension process woken by an APNs
location push) which needs the `com.apple.developer.location.push` entitlement,
a shared App Group, `Always` authorization, *and* server infrastructure to send
the pushes. It is a pull model: no server, no location.

This library targets "works while backgrounded or suspended", not "survives
force-quit". That is a deliberate scope decision.

## Install

```sh
npx expo install expo-background-geolocation
```

Add the plugin to `app.json`:

```json
{
  "expo": {
    "plugins": [
      ["expo-background-geolocation", {
        "locationAlwaysAndWhenInUsePermission": "We record your route in the background so your trips are complete even when the app is closed.",
        "motionPermission": "Motion data lets us detect when you stop moving, which saves a lot of battery."
      }]
    ]
  }
}
```

Requires a development build. This cannot work in Expo Go.

## Usage

```ts
import BackgroundGeolocation from 'expo-background-geolocation';

// Module scope, once.
const sub = BackgroundGeolocation.onLocation(
  (location) => console.log('[location]', location.coords),
  (error) => console.warn('[location error]', error)
);

BackgroundGeolocation.onMotionChange(({ isMoving, location }) => {
  console.log(isMoving ? 'started moving' : 'went stationary', location.coords);
});

await BackgroundGeolocation.ready({
  desiredAccuracy: -1,
  distanceFilter: 10,
  stopTimeout: 5,
  stationaryRadius: 150,
  url: 'https://api.example.com/locations',
  autoSync: true,
  stopOnTerminate: false,
  startOnBoot: true,
  notification: { title: 'Trip in progress', text: 'Recording your route' },
});

const status = await BackgroundGeolocation.requestPermission();
await BackgroundGeolocation.start();
```

## Documentation

| Document | Covers |
|---|---|
| [`docs/README.md`](docs/README.md) | Documentation index (English and Vietnamese), with the diagram list |
| [`docs/integration.md`](docs/integration.md) | Install, plugin config and opt-outs, permission flow, running the example, troubleshooting |
| [`docs/roadmap.md`](docs/roadmap.md) | Implementation plan and milestone order |
| [`CLAUDE.md`](CLAUDE.md) | Working agreement for Claude Code: invariants, roadmap, anti-goals |
| [`docs/architecture.md`](docs/architecture.md) | The six layers, why the controller is a singleton, durable state, queue semantics |
| [`docs/modules.md`](docs/modules.md) | Every module and function, with what is unimplemented marked |
| [`docs/flows.md`](docs/flows.md) | Cold start, start/stop, going stationary, waking, sync, geofences, permissions |
| [`docs/state-machine.md`](docs/state-machine.md) | The algorithm, the elasticity curve, and the iOS 17+ tiering |
| [`docs/parity.md`](docs/parity.md) | All 81 commercial-SDK config options with a verdict, plus anti-goals |
| [`docs/platform-compliance.md`](docs/platform-compliance.md) | Play Console and App Review requirements, version timeline, release checklist |
| [`diagrams/`](diagrams/) | Multi-page draw.io source for every diagram |

## Architecture

```
src/                      TypeScript API: the only layer apps touch
  types.ts                Config, Location, Geofence, events
  index.ts                BackgroundGeolocation facade
  BackgroundGeolocationModule.ts    requireNativeModule binding

android/.../
  BackgroundGeolocationModule.kt    Expo DSL façade. No logic.
  TrackingController.kt             Process-wide orchestrator (singleton)
  MotionStateMachine.kt             the core algorithm. Pure, JVM-testable
  TrackingService.kt                Foreground service + notification
  LocationEngine.kt                 FusedLocationProvider + activity transitions
  GeofenceEngine.kt                 GeofencingClient
  LocationStore.kt                  SQLite queue + geofence registry
  SyncWorker.kt                     WorkManager HTTP upload
  TransitionReceiver.kt             Geofence/activity broadcasts (wake path)
  BootReceiver.kt                   startOnBoot

ios/
  BackgroundGeolocationModule.swift Expo DSL façade. No logic.
  TrackingController.swift          Process-wide orchestrator (singleton)
  MotionStateMachine.swift          twin of the Kotlin one, change together
  LocationEngine.swift              CLLocationManager + CMMotionActivityManager
  GeofenceEngine.swift              Region monitoring
  LocationStore.swift               SQLite queue + geofence registry
  SyncService.swift                 URLSession upload
  BackgroundGeolocationAppDelegate.swift   background-relaunch entry point

plugin/                   Expo config plugin (manifest, Info.plist)
```

Two invariants worth preserving:

1. **No tracking logic in the module files.** The Expo module is created and
   destroyed with the React context; tracking must not be. Everything lives in
   the `TrackingController` singleton, with durable state in
   SharedPreferences/UserDefaults and SQLite.
2. **The two state machines are twins.** They are deliberately line-for-line
   comparable. When they drift, the platforms behave differently and the library
   stops being trustworthy.

## First build checklist

1. `cd example && npx expo run:android`: fix Kotlin compile errors
2. `npx expo run:ios`: fix Swift compile errors
3. Grant permissions, `start()`, walk 200m, confirm `location` events
4. Sit still 6 minutes, confirm `motionchange isMoving:false` and that GPS stops
5. Walk out of the stationary radius, confirm it wakes
6. Background the app, repeat steps 3 to 5
7. Android: `adb shell am kill <pkg>`, walk, confirm the geofence wakes the process
8. iOS 26: force-quit, walk 1km, see whether anything arrives (see above)
9. Then, and only then, worry about tuning

## Writing tests

`MotionStateMachine` on both platforms takes an injectable clock and touches no
platform APIs, so the whole decision layer is unit-testable without a device:

```kotlin
val machine = MotionStateMachine(Config(stopTimeout = 1f), clock = { fakeNow })
machine.start()
machine.onLocation(fix(speed = 0f, at = fakeNow))
fakeNow += 61_000
assertTrue(machine.onTick().any { it is Effect.SetStationaryGeofence })
```

Start there. It is the cheapest place to catch the bugs that otherwise require
a car and an afternoon.

## More from the author

Other MIT-licensed, Expo-native packages by the same author:

- [expo-morph-menu](https://anhtuank7c.github.io/expo-morph-menu/): a floating button that morphs into a menu, then into a full-screen expo-router route and back.
- [expo-morph-carousel](https://anhtuank7c.github.io/expo-morph-carousel/): a carousel whose images melt into each other like liquid as the pages slide, drawn with Skia.
- [expo-stt](https://anhtuank7c.github.io/expo-stt/): speech-to-text for Expo with the same behaviour on iOS, Android and web.
- [expo-pdf-reader](https://github.com/anhtuank7c/expo-pdf-reader): a fast PDF reader on PDFium with tiled rendering, annotations, search and signing.

## License

MIT
