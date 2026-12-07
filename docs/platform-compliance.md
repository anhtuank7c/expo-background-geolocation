# Platform compliance

> 🌐 **English** · [Tiếng Việt](platform-compliance.vi.md) — English is the primary version; the Vietnamese file is a secondary translation.

What the platforms and the stores require, and which of it is the library's job versus the
host app's. Verified against platform documentation in December 2026; re-check before each
release, because this is the fastest-moving part of the project.

---

## Android

### Permission and service requirements

Android attaches four requirements to a location foreground service: a declared service
type, the permission for that type, a visible notification, and a Play Console review form
— plus a second form when the app also requests `ACCESS_BACKGROUND_LOCATION`.

| Requirement | Where it lives |
|---|---|
| `android:foregroundServiceType="location"` | library manifest + surfaced by the config plugin |
| `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` | config plugin. The type-specific one is required from API 34 |
| Ongoing notification | `TrackingService.buildNotification` |
| `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` | config plugin |
| `ACCESS_BACKGROUND_LOCATION` | config plugin, **opt-out-able** |
| `ACTIVITY_RECOGNITION` (API 29+) | config plugin, opt-out-able |
| `POST_NOTIFICATIONS` (API 33+) | config plugin |

### The constraint that shapes the architecture

Apps targeting Android 12 (API 31) or higher cannot start a foreground service while in the
background, with narrow exceptions. More specifically for this library: **a `location`-type
foreground service cannot be created while the app is in the background unless
`ACCESS_BACKGROUND_LOCATION` has been granted.**

Consequences:

- the stationary→moving wake path structurally depends on background location permission
- `BootReceiver` runs in the background, so `startOnBoot` only fully works with that
  permission; without it we restore geofence monitoring only
- the foreground service therefore stays up for the whole session (see `architecture.md`)

### Version timeline worth tracking

| Version | Change affecting this library |
|---|---|
| 10 (29) | `ACCESS_BACKGROUND_LOCATION` introduced; must be a separate second prompt |
| 10 (29) | `ACTIVITY_RECOGNITION` becomes a runtime permission |
| 12 (31) | Foreground services cannot be started from the background |
| 13 (33) | `POST_NOTIFICATIONS` runtime permission; users can stop the app from Active apps |
| 14 (34) | Type-specific foreground-service permissions become mandatory |
| 15 (35) | `dataSync`/`mediaProcessing` get background time limits; `dataSync` cannot launch from `BOOT_COMPLETED`. `location` has no automatic timeout |
| 16 | Job runtime quotas for background jobs started from a foreground service — affects `SyncWorker`, not the location service |
| 17 (from 2027-01-27) | Apps targeting 17+ use the Android location button for one-time precise location; declared with `onlyForLocationButton` |

### Google Play review — the host app's job, which the library must enable

Play checks three things for background location:

1. the declaration form at **Play Console → App content → Sensitive app permissions →
   Location permissions**
2. a **prominent in-app disclosure before the runtime prompt**
3. a valid privacy policy, entered in Play Console and linked inside the app, covering
   location

Rules for the disclosure that cause most rejections:

- it must appear **before** the location runtime permission prompt
- it must appear during **normal use**, not behind a settings menu
- it must contain the word **"location"**
- it must indicate background use with one of: **"background"**, **"when the app is
  closed"**, **"always in use"**, **"when the app is not in use"**
- a demonstration **video of 30 seconds or less**: disclosure → system prompt → the feature
  working in the background

And the rule that decides the outcome: **Play rejects background location for features that
can work in the foreground, or where a foreground service would do.** Approval depends on
background access being required for the app's core functionality.

#### What this means for the library's API

Two hard requirements:

- **`requestPermission()` must support a disclosure step before the prompt.** ✅ Implemented
  via `backgroundPermissionRationale` (Android): when a `message` is configured,
  `requestPermission()` shows a prominent disclosure dialog **before** redirecting to the
  background-location prompt — positive proceeds, negative resolves without background access.
  `{applicationName}` / `{backgroundPermissionOptionLabel}` are substituted, and a warning is
  logged if the message fails Play's wording rules (contains "location" + a background phrase;
  enforced by the pure, unit-tested `Disclosure` helper). The dialog wiring itself is not yet
  device-verified. The host app is still responsible for configuring a compliant message and
  for the Play Console declaration + privacy policy — the library only makes the required
  disclosure step possible.
- **Not declaring `ACCESS_BACKGROUND_LOCATION` must be a documented first-class path.**
  `enableBackgroundLocation: false` exists in the config plugin, but it is currently
  presented as an opt-out. It should be presented as the right default for any app whose
  tracking begins from a user action in the foreground — which is most of them — because
  asking for a permission you do not need is itself grounds for rejection.

Also note: because permissions a dependency declares cannot be un-declared by omission, the
plugin emits opted-out permissions with `tools:node="remove"`.

---

## iOS

### Info.plist and capabilities

| Key | Required for |
|---|---|
| `UIBackgroundModes: ["location"]` | background location at all. Without it, setting `allowsBackgroundLocationUpdates` raises at runtime |
| `NSLocationWhenInUseUsageDescription` | any location access |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | the Always prompt. Without it iOS silently refuses to show it and authorization never upgrades |
| `NSMotionUsageDescription` | `CMMotionActivityManager` |
| `NSLocationTemporaryUsageDescriptionDictionary` | `requestTemporaryFullAccuracy`, one sub-key per purpose key |
| `UIBackgroundModes: ["fetch"]` | `BGAppRefreshTask` — **opt-in** |
| `UIBackgroundModes: ["processing"]` | `BGProcessingTask` / `BGContinuedProcessingTask` — **opt-in** |
| `BGTaskSchedulerPermittedIdentifiers` | every task identifier. Missing → `submit(_:)` throws `notPermitted` |
| `NSLocationRequireExplicitServiceSession` | optional; opts into explicit `CLServiceSession` use |

### Authorization and relaunch

Only `Always` authorization lets iOS launch a terminated app, and only for the
significant-change, visits and region-monitoring services. With `WhenInUse`, a terminated
app must be reopened by the user before background updates resume.

Two caveats to document for users rather than work around:

- when Background App Refresh is off for the app, significant-change and region-monitoring
  events are not delivered
- **on iOS 26 there are credible developer reports that relaunch of a terminated app no
  longer happens at all**, for significant-change and region monitoring alike. Verify on a
  real iOS 26 device before promising anything about force-quit behaviour. This library's
  stated scope is "works while backgrounded or suspended", not "survives force-quit".

The only remaining route for force-quit delivery is a `CLLocationPushServiceExtension`: a
separate extension process woken by an APNs location push. It needs the
`com.apple.developer.location.push` entitlement on both app and extension, a shared App
Group, `Always` authorization, and server infrastructure to send the pushes — it is a pull
model, so no server means no location. Developers also report the entitlement request option
no longer being visible in the Apple Developer Portal. **Out of scope.**

### Background modes are not free — measure after every change

There are credible reports that `CLServiceSession(authorization: .always)` delivery became
unreliable on iOS 18 after an app added `BGProcessingTask`s, while significant location
changes were unaffected.

Policy for this library:

1. `location` is the only background mode enabled by default
2. `fetch` and `processing` are **opt-in** config-plugin props, off by default
3. after any change to the background-mode set, re-measure location delivery over a
   multi-hour real-device run before shipping
4. document that the host app's own background tasks draw on the same budget

### BGTaskScheduler mapping

| Task type | Mode required | Use here |
|---|---|---|
| `BGAppRefreshTask` | `fetch` | Flush the upload queue (~30s); the wake mechanism for `schedule` on iOS |
| `BGProcessingTask` | `processing` | Prune the DB, drain a large backlog; runs when idle or charging |
| `BGContinuedProcessingTask` (iOS 26+) | `processing` | Work the user explicitly started in the foreground and that continues in background — e.g. "start trip". Not for recurring maintenance or silent sync |

### App Review

The purpose strings are what a reviewer reads, and they must justify *background* use
specifically. Vague justification is the usual rejection cause. The config plugin's defaults
are deliberately generic placeholders — apps must replace them with text describing what
they actually do.

---

## Release checklist

Before any release that touches permissions, services or background modes:

- [ ] `npm run typecheck` clean
- [ ] Android builds and a real device completes the on-device sequence in the root README
- [ ] iOS builds and a real device completes the same sequence
- [ ] iOS 26 force-quit behaviour re-verified; README updated if it changed
- [ ] background-mode set unchanged, or location delivery re-measured over several hours
- [ ] `docs/parity.md` updated for any new config option
- [ ] `types.ts`, `Config.kt`, `Config.swift` agree on every option
- [ ] both `MotionStateMachine` files still mirror each other
- [ ] README build-status table still truthful
