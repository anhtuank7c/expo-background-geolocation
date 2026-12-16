# Running the example on a real device

> **English** and [Tiếng Việt](running-on-device.vi.md)

Background location can only be trusted once it has run on real hardware: a simulator or emulator
cannot reproduce Doze, OEM background suppression, iOS suspension, `liveUpdates` self-pause/resume,
or an OS relaunch. This guide walks through installing the [`example/`](../example) dev-build app on a
physical **Android** and **iOS** device, and reading the results the honest way: from the SQLite
queue, not the on-screen log.

> **The example cannot run in Expo Go.** The package ships native code, so a development build is
> required. These are `npx expo run:*` builds, not Expo Go.

## Prerequisites

```bash
npm install            # in the REPOSITORY ROOT, not example/; see example/README.md
cd example
```

The example resolves the package from `../src` and shares the root `node_modules`; installing inside
`example/` instead gives a second copy of React and hard-to-trace errors.

---

## Android (a real device)

This is the platform the project has verified on hardware. You do **not** need any paid account.

1. **Enable developer options + USB debugging** on the phone: Settings → About phone → tap *Build
   number* 7× → back → Developer options → **USB debugging** on.
2. **Connect** the phone by cable and accept the "Allow USB debugging?" prompt. Confirm it is seen:
   ```bash
   adb devices        # your device should be listed as "device" (not "unauthorized")
   ```
3. **Build and install** the dev build (first run compiles the Kotlin):
   ```bash
   npx expo run:android --device
   ```
   If several devices are attached, `--device` lets you pick.
4. **Grant permissions** when the app prompts: *While using the app* first, then **Allow all the
   time** (Android 10+ shows background location as a separate, later prompt; the flow is in
   [`docs/flows.md`](flows.md) §7).
5. For a realistic test, leave the device **off the battery-optimization whitelist** first, then
   compare with it whitelisted: the OEM wake path depends on it (see the `CLAUDE.md` status table).

After the first install, `npx expo start --dev-client` reloads JS without rebuilding.

---

## iOS (a real device) with a *free* Apple ID

A paid Apple Developer Program membership ($99/yr) is **not** required to run on your own iPhone, and
a free Apple ID is enough for everything this project needs verified. Background location rides on an
`Info.plist` background mode (the config plugin sets it) plus a runtime permission, not a paid
entitlement. The only free-account gate that touches us is `CLLocationPushServiceExtension`, which
backs the **force-quit** route, a deliberate anti-goal (see [`docs/parity.md`](parity.md)), so no
part of the tiered-rewrite verification is blocked.

You need a **Mac with Xcode** and an iPhone on **iOS 17 or 18** to exercise the modern tier
(`liveUpdates`, `CLServiceSession`, `CLMonitor`). On iOS 16.4-16.x the app runs the Legacy
`CLLocationManager` path instead.

1. **Enable Developer Mode** on the iPhone (required on iOS 16+): Settings → Privacy & Security →
   **Developer Mode** → on → reboot → confirm.
2. **Add your Apple ID** to Xcode: Xcode → Settings → Accounts → **+** → Apple ID (free).
3. **Set signing**. Open the workspace and select the target:
   ```bash
   open example/ios/bggeoexample.xcworkspace
   ```
   Target `bggeoexample` → **Signing & Capabilities** → "Automatically manage signing" (ticked) →
   **Team** = *(Your Name) (Personal Team)*. The bundle id is already a unique
   `vn.meohamhoc.bglocation` (a placeholder `com.example.*` is rejected by free provisioning as
   "failed to register bundle identifier"); if you fork this, change it to your own reverse-DNS id in
   [`example/app.json`](../example/app.json).
4. **Build and install** (first run compiles the Swift):
   ```bash
   npx expo run:ios --device        # pick your iPhone, or pass --device "<name>"
   ```
5. **Trust the certificate** on the phone: Settings → General → VPN & Device Management → trust your
   developer certificate.
6. **Grant "Always"** location when prompted: the modern tier needs it for background delivery and
   relaunch.

### Free-account caveats that matter for these tests

| Caveat | Why it matters here |
| --- | --- |
| **7-day signing expiry** | A free provisioning profile stops launching the app after 7 days. Fine for a test session; re-run `expo run:ios --device` to re-sign. Not for a multi-week unattended soak. |
| **Unplug before testing relaunch** | The Xcode debugger keeps the app alive and masks the real suspend → terminate → OS-relaunch behaviour. Launch from the home screen, unplug, and let it background/suspend naturally. |
| **Read from SQLite, not the UI** | A backgrounded/relaunched app has no JS event sink; persistence is native and unconditional (invariant #5), so the DB is the source of truth. See below. |

---

## Reading results from the SQLite queue

The event log on screen only shows what arrives while JS is alive. For background, suspended or
relaunched runs, inspect the native queue directly: this is how every verified claim in `CLAUDE.md`
was measured.

**Android** (the app is debuggable, so `run-as` works):

```bash
# dump the whole locations table
adb shell "run-as vn.meohamhoc.bglocation sqlite3 \
  /data/data/vn.meohamhoc.bglocation/databases/expo_background_geolocation.db \
  'SELECT datetime(timestamp/1000,\"unixepoch\"),is_moving,event,geofence_action,odometer FROM locations ORDER BY timestamp;'"
```

If the device has no `sqlite3`, copy the DB out instead:
`adb shell "run-as vn.meohamhoc.bglocation cat databases/expo_background_geolocation.db" > dump.db` and open
`dump.db` locally.

**iOS**: Xcode → **Window → Devices and Simulators** → your iPhone → select the app → gear menu →
**Download Container...**. Right-click the `.xcappdata` → *Show Package Contents* →
`AppData/Library/Application Support/expo_background_geolocation.sqlite`. Open it with any SQLite
viewer and query the `locations` table.

Columns worth watching: `event` (`location` / `motionchange` / `geofence` / `activitychange`),
`is_moving`, `geofence_identifier` / `geofence_action`, `accuracy`, `odometer`, `timestamp`.

---

## What to exercise (and what's still unproven on iOS)

Follow the ordered walkthrough in [`example/README.md`](../example/README.md#what-to-exercise-in-order):
start → walk → stand still → wake → geofence → sync → background → kill. On Android that path is
hardware-verified. On iOS it has **only run on a simulator**; a physical run is exactly what closes
the open items tracked as `TODO(live-verify)`:

- `liveUpdates` pausing itself when stationary and resuming on its own (iOS 17+);
- the background session keeping delivery alive while suspended;
- OS **relaunch** of a terminated app, and the iOS 18 `CLServiceSession(.always)` background delivery;
- `CLMonitor` geofence boundaries actually firing (expect 3-5 min latency);
- the `@MainActor` concurrency changes behaving correctly over the Legacy path.

> HTTP **sync** has no server wired in the example by default: add a `url` in `App.tsx` to exercise
> it. See [`example/README.md`](../example/README.md#configuration).

When an iOS run confirms these, update the `CLAUDE.md` status table and the
[`roadmap.md`](roadmap.md) M1 row from In progress (compiles) to Done (verified). Until then, do not describe the
iOS modern tier as working. See the [README build status](../README.md).
