# iOS Live Activity (Dynamic Island) — extension point

This folder holds the Swift source for a delivery **Live Activity**: the
lock-screen banner and Dynamic Island that show the customer a live ETA. It is an
**opt-in native extension point**, consistent with the library's stance that
`expo-background-geolocation` stays UI-less and does not build Live Activities for
you (the app owns its UI).

These files are **not wired into the build by default** — a Live Activity needs a
**Widget Extension target**, which Expo's prebuild cannot add on its own.

## Why it isn't automatic

ActivityKit widgets must live in a Widget Extension (a separate build target with
its own `Info.plist` and the `NSSupportsLiveActivities` key in the **app**'s
`Info.plist`). Expo config plugins can set the Info.plist flag, but adding a new
Xcode target is beyond a plain `expo prebuild`. Two honest paths:

1. **`@bacons/apple-targets`** — an Expo config plugin that generates extension
   targets from a config file. Point it at this folder's Swift files.
2. **Manual Xcode target** — after `npx expo prebuild`, add a Widget Extension in
   Xcode, add `DeliveryActivityAttributes.swift` to **both** the app and the
   extension targets, and add `DeliveryLiveActivity.swift` to the extension.

Then set in `app.json`:

```json
"ios": { "infoPlist": { "NSSupportsLiveActivities": true } }
```

## Starting and updating the Activity

ActivityKit has no Expo binding in this example, so you drive it from a tiny
native module (or a community package such as `expo-live-activity`). The shape:

```swift
// Start when the order is assigned
let activity = try Activity.request(
  attributes: DeliveryAttributes(orderId: orderId, restaurantName: name),
  content: .init(state: .init(etaMinutes: 12, remainingMetres: 2300, isMoving: true),
                 staleDate: nil))

// Update as the driver moves — feed it the same data the map uses, which in this
// example arrives over the Socket.IO `tracking:update` event.
await activity.update(.init(state: .init(etaMinutes: eta, remainingMetres: left,
                                         isMoving: moving), staleDate: nil))

// End on delivery
await activity.end(nil, dismissalPolicy: .immediate)
```

For updates while the app is backgrounded, push `ContentState` via **ActivityKit
push tokens** from the tracking server (APNs), rather than relying on the app
being foregrounded. That keeps the banner fresh even when the customer isn't
looking at the app — the same reason the driver side uses background location.

## Android

The equivalent is a Live Update / ongoing notification (Android 16's
`ProgressStyle`), also app-owned. Not scaffolded here; the foreground-service
notification the library already shows is the baseline.
