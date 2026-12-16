# Integration guide

> 🌐 **English** · [Tiếng Việt](integration.vi.md) — English is the primary version; the Vietnamese file is a secondary translation.

How to add `expo-background-geolocation` to an app: install, configure the plugin, request
permission the way the stores require, start tracking, and debug the common failures.

> **Status.** This library is a scaffold — the native code has not been compiled or run on a device
> yet (see the [README build status](../README.md)). The steps below
> describe the intended integration; expect to hit native compile errors on the first build, and
> report what you find.

## 1. Requirements

- A **development build** or a release build. The module has native code, so it **cannot run in
  Expo Go**.
- Expo SDK 58 or later, React Native 0.88 or later.
- Android: `compileSdk`/`targetSdk` 34+ to get the Android 14 foreground-service behavior right.
- iOS: deployment target 16.4 or later (the `expo-modules-core` floor for this SDK).

## 2. Install

```sh
npx expo install expo-background-geolocation
```

Add the config plugin to `app.json` (or `app.config.js`). The iOS permission strings are required —
Apple rejects vague justifications, so describe what the app actually does:

```json
{
  "expo": {
    "plugins": [
      [
        "expo-background-geolocation",
        {
          "locationAlwaysAndWhenInUsePermission": "We record your route in the background so your trips are complete even when the app is closed.",
          "locationWhenInUsePermission": "We show your location on the map.",
          "motionPermission": "Motion data lets us detect when you stop moving, which saves battery."
        }
      ]
    ]
  }
}
```

Then rebuild the native project:

```sh
npx expo prebuild --clean   # regenerate android/ and ios/ with the plugin applied
npx expo run:android        # or run:ios
```

### Plugin options

| Option | Platform | Default | Effect |
| --- | --- | --- | --- |
| `locationAlwaysAndWhenInUsePermission` | iOS | — | `NSLocationAlwaysAndWhenInUseUsageDescription`. No default on purpose. |
| `locationWhenInUsePermission` | iOS | — | `NSLocationWhenInUseUsageDescription`. |
| `motionPermission` | iOS | — | `NSMotionUsageDescription`, for activity-based stop detection. |
| `temporaryFullAccuracyPurposeKey` / `temporaryFullAccuracyPermission` | iOS | — | A purpose key + string for `requestTemporaryFullAccuracy`. |
| `enableBackgroundLocation` | Android | `true` | Set `false` to leave `ACCESS_BACKGROUND_LOCATION` out of the manifest. |
| `enableActivityRecognition` | Android | `true` | Set `false` to drop `ACTIVITY_RECOGNITION`. |
| `enableStartOnBoot` | Android | `true` | Set `false` to drop `RECEIVE_BOOT_COMPLETED` and the boot receiver. |
| `enableBatteryOptimizationExemption` | Android | `false` | Set `true` to declare `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, enabling the one-tap exemption dialog. Play-sensitive — see §7. |

The plugin adds the iOS `location` background mode and the Android foreground-service, geofence and
(optionally) boot entries. See [platform-compliance.md](platform-compliance.md) for which background
modes to declare and why the set is kept minimal.

### Foreground-only (no background permission)

Google Play rejects background location for features a foreground service could serve. If the app
only needs tracking while it is open, set `enableBackgroundLocation: false`:

```json
["expo-background-geolocation", { "enableBackgroundLocation": false }]
```

Understand the trade-off first: without `ACCESS_BACKGROUND_LOCATION`, Android refuses to **create** a
location foreground service while the app is backgrounded — which is the stationary-exit wake-up
path. Tracking then works only while the app is in the foreground. This is a documented first-class
path, not a hidden flag.

## 3. Request permission (with prominent disclosure)

Google Play requires a **prominent disclosure shown before the runtime permission prompt**, in normal
use, containing the word "location" plus one of "background" / "when the app is closed" /
"always in use" / "when the app is not in use". Show your own screen or dialog first, then call
`requestPermission()`:

```ts
// After the user has read and accepted your disclosure screen:
const status = await BackgroundGeolocation.requestPermission();
```

On Android 10+ background location must be a **second, separate** prompt after foreground permission
is granted; the native layer sequences this for you and resolves once both have been answered. On
iOS, `requestPermission()` maps to the When-In-Use → Always escalation.

Listen for provider changes instead of building permission UI inside the library:

```ts
BackgroundGeolocation.onProviderChange((state) => {
  // state.status, state.gps, state.network, state.accuracyAuthorization
});
```

## 4. Minimal usage

Call `ready()` once at app start, at module scope where possible, before anything else:

```ts
import BackgroundGeolocation from 'expo-background-geolocation';

const sub = BackgroundGeolocation.onLocation(
  (location) => console.log('[location]', location.coords),
  (error) => console.warn('[location error]', error),
);

BackgroundGeolocation.onMotionChange(({ isMoving, location }) => {
  console.log(isMoving ? 'started moving' : 'went stationary', location.coords);
});

await BackgroundGeolocation.ready({
  desiredAccuracy: -1, // High
  distanceFilter: 10,
  stopTimeout: 5,
  stationaryRadius: 150,
  url: 'https://api.example.com/locations',
  autoSync: true,
  stopOnTerminate: false,
  startOnBoot: true,
  notification: { title: 'Trip in progress', text: 'Recording your route' },
});

await BackgroundGeolocation.start();
```

Config persists natively, so a cold start after process death resumes with the previous settings.
Pass `reset: true` to discard them. The full option list is in [parity.md](parity.md), and every
method and event in [modules.md](modules.md).

### Persistence and sync

Every location is written to SQLite **before** it is emitted to JS, so nothing is lost when no
listener (or no JS at all) is present. With `url` set and `autoSync: true`, the queue uploads on its
own; otherwise call `BackgroundGeolocation.sync()`. Inspect the queue with `getCount()` and
`getLocations()`.

## 5. Run the example

The repository's [`example/`](../example) app exercises the whole surface (start/stop, `changePace`,
`getCurrentPosition`, geofences, odometer, sync) with an on-screen event log.

```sh
npm install              # in the repository root
cd example
npx expo run:android     # or: npx expo run:ios (needs a Mac)
```

See [`example/README.md`](../example/README.md) for what to exercise, in order, and the device
checklist.

## 6. Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| `Cannot find native module 'BackgroundGeolocation'` | Running in Expo Go, or the native project was not rebuilt. Use a development build and run `npx expo prebuild --clean` then `expo run:*`. |
| No `location` events while walking | Permission not granted, or location services off. Check `onProviderChange` / `getProviderState()`. On Android, confirm the foreground-service notification is showing. |
| Events stop after a few minutes standing still | Expected: the state machine went **stationary** and turned the GPS off to save battery. You should have seen `motionchange isMoving:false`. It wakes on the stationary-geofence exit (`stationaryRadius`, default 150 m). |
| Tracking dies when the app is backgrounded (Android) | `ACCESS_BACKGROUND_LOCATION` not granted, or `enableBackgroundLocation: false`. Android cannot create the location foreground service from the background without it. |
| Nothing after force-quit | Out of scope by design. See [the force-quit section of the README](../README.md#the-ios-force-quit-problem). |
| iOS location indicator stays lit / battery drains after `stop()` | Geofence monitoring follows the tracking session. `stop()` tears down geofence monitoring (the indicator goes dark); `start()` / `startGeofences()` re-arm the persisted geofences. If the indicator stays on, a geofences-only session (`startGeofences()`) is still active, or a geofence was added after `stop()` (adding one while stopped only saves it to the registry; it is not monitored until the next start). The geofence registry survives `stop()`; active monitoring does not. |
| Tracking stops overnight on a specific phone, or never resumes after going stationary | OEM Doze / battery optimization (Xiaomi, Oppo, Vivo, Huawei, …). The stationary wake-up broadcasts are not delivered to an idled app. Run the exemption flow — see §7. |
| `stationaryRadius` below 25 m warns / false exits | Neither platform honors a radius that small; GPS jitter triggers false exits. Use 150 m or more. |
| Uploads never happen | No `url` set, `autoSync` off, or (iOS) the app is suspended — background `URLSession` is not implemented yet, so iOS uploads currently need the app awake. |
| Geofences past the cap do nothing | Android monitors 100 regions, iOS only 20. Geofence paging ("infinite geofencing") is not implemented yet; see [parity.md](parity.md). |
| `Failed to create an instance of class androidx.work.impl.WorkDatabase` crash in a **minified release** (Android) | The library syncs via WorkManager, whose internal Room database is loaded reflectively and can be stripped by R8. The library ships consumer keep rules (`android/proguard-rules.pro`) that prevent this, so a normal minified release works. If you still hit it, something is dropping consumer ProGuard rules — don't disable them, and don't pass `-dontobfuscate`-style overrides that exclude `androidx.work.impl.**` / `androidx.room.**`. |

For issues the table does not cover, open a
[bug report](https://github.com/anhtuank7c/expo-background-geolocation/issues/new?template=bug_report.yml)
with `debug: true`, `logLevel: 5` and the native log lined up against what the device was doing.

## 7. Battery optimization and OEM auto-start (Android)

This is the single biggest reason background tracking "works on my phone" but dies on a user's. When
the app goes stationary it turns the GPS off and relies on a geofence-exit (and activity-transition)
broadcast to wake back up when the user moves. On Doze-aggressive OEMs — Xiaomi/MIUI, Oppo/ColorOS,
Vivo, Huawei — **the OS does not deliver those broadcasts to an app it has put to sleep**, so tracking
silently never resumes. This was observed on a real device: with the app un-exempted, a full walk
produced zero wake-ups; the foreground service and all the wake code were fine — the broadcasts simply
never arrived.

The fix is to get the app exempted. Expose it in onboarding, after permission is granted:

```ts
// After requestPermission() succeeds and start() is running:
if (!(await BackgroundGeolocation.isIgnoringBatteryOptimizations())) {
  await BackgroundGeolocation.requestIgnoreBatteryOptimizations();
  // The prompt is async; re-check when the user comes back to your screen.
}

// Xiaomi/Oppo/Vivo/Huawei also gate a *separate* "auto-start" switch. You can't
// set it programmatically, and only MIUI lets you read it — so check, then send
// the user to the screen and explain what to toggle:
if ((await BackgroundGeolocation.isAutoStartEnabled()) !== 'enabled') {
  await BackgroundGeolocation.openSettings('autostart');
}
```

- `requestIgnoreBatteryOptimizations()` resolves `true` if the app is already exempt. Otherwise it
  shows the **one-tap** system dialog when the app declares the permission (plugin option
  `enableBatteryOptimizationExemption: true`), or the battery-optimization **settings list** when it
  does not, and resolves `false` — re-check with `isIgnoringBatteryOptimizations()` afterward.
- `openSettings('autostart')` deep-links to the OEM auto-start manager when the ROM is recognized, and
  falls back to the app-details page otherwise. Component names are undocumented and version-specific,
  so treat it as best-effort and guide the user with your own copy.
- `isAutoStartEnabled()` reads that switch as a tri-state — `'enabled'` / `'disabled'` / `'unknown'` —
  so onboarding can verify auto-start instead of sending the user in blind. Only MIUI exposes it (via a
  reflected app-op); everything else resolves `'unknown'`. **Never treat `'unknown'` as "off"** — it
  means the state is unreadable on this device, so fall back to guiding the user (and the per-vendor
  pages below). There is no API on any OEM to *set* it.

**Play policy:** `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` is a sensitive permission. Google Play requires
a Permissions Declaration justifying it; a persistent, user-initiated background feature such as
continuous location tracking is an accepted use case. If you would rather not make that declaration,
leave `enableBatteryOptimizationExemption` off — the flow still works through the settings list, just
without the one-tap dialog.

### Per-OEM instructions: dontkillmyapp.com

The exact steps differ by vendor *and* ROM version, and there are far too many to document — or reliably
deep-link — from a library. [**dontkillmyapp.com**](https://dontkillmyapp.com/) is the community-maintained
(libre; [urbandroid-team/dont-kill-my-app](https://github.com/urbandroid-team/dont-kill-my-app)) catalog of
exactly this: per-vendor, step-by-step fix guides, plus a 0–5 severity score — Xiaomi and Huawei are rated
**5** (the worst), Samsung and OnePlus close behind. Each vendor has a stable page at
`https://dontkillmyapp.com/<vendor>` (e.g. `/xiaomi`, `/samsung`, `/huawei`, `/oppo`, `/vivo`, `/realme`).

When `openSettings('autostart')` can't deep-link a device — its OEM component names are undocumented and
change between ROM versions — a good guided-help fallback is to open that page for the user's manufacturer:

```ts
import * as Device from 'expo-device';
import { Linking } from 'react-native';

const vendor = (Device.manufacturer ?? '').toLowerCase();
await Linking.openURL(`https://dontkillmyapp.com/${vendor}`); // generic page for unknown vendors
```

The site also publishes a benchmark app (`com.urbandroid.dontkillmyapp`) users can run to see how
aggressively their specific device kills background work. Treat it as the authoritative, always-current
source for the device-specific steps this flow can't cover itself.
