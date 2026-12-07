# Nearby app (Expo)

The mobile half of the example: one Expo app where you sign in, add friends by
handle, and see each other move on a live map — sharing your own location
continuously via `expo-background-geolocation`. State is managed with **Redux
Toolkit**; live presence arrives over Socket.IO.

> **Status — iOS Simulator (iPhone 17), run against the live server.** The app's
> UI and live-server path are **verified running**: sign-in, the friend graph,
> live presence on the map over Socket.IO, and ghost mode — the screenshots below
> are real captures driven by a second user streaming location. Two things are
> **not** yet verified: it has not run on Android or a physical iOS device, and
> the **device-side *sharing*** path (`startSharing`) is not exercised in these
> captures because the library's iOS geofence monitor currently **crashes on the
> simulator** (`NSInternalInconsistencyException: Monitor name is not valid`, in
> `CLMonitorRegionMonitor`) the moment tracking starts — a known library bug, not
> an app bug. The viewer path above does not depend on it.

## Screenshots

<p align="center">
  <img src="../docs/login.png" width="30%" alt="Sign in" />
  &nbsp;
  <img src="../docs/map.png" width="30%" alt="A friend live on the map" />
  &nbsp;
  <img src="../docs/ghost.png" width="30%" alt="Ghost mode — sharing paused" />
</p>

<p align="center"><em>Sign in · a friend (Alice) live on the map with battery / moving / last-seen · ghost mode hides the pin and shows "paused"</em></p>

## Architecture (Redux Toolkit)

```
src/
  store/
    index.ts            configureStore: auth + presence slices, RTK Query, socket middleware
    api.ts              RTK Query — server cache, dedup, tag invalidation, bearer injected from state
    authSlice.ts        the session (token → the library's authorization) + sharing mode
    presenceSlice.ts    latest presence per friend id + a capped place-event feed (normalised)
    socketMiddleware.ts one long-lived Socket.IO connection → presence:update / place:event
    hooks.ts            typed useAppDispatch / useAppSelector
  services/geolocation.ts  configures the library for all-day sharing; mirrors places → geofences
  components/           FriendsMap (react-native-maps), FriendRow  (both memoised)
  screens/              LoginScreen, MapScreen
App.tsx                 Provider + signed-in switch
```

### Performance & correctness choices

- **RTK Query** caches server reads (friends, requests, places) and dedups
  requests; the live socket feed writes into a separate normalised slice keyed by
  friend id, so one friend's update only re-renders that marker/row.
- **One socket, owned by middleware** — not a component effect — so it survives
  re-renders and screen switches without reconnect churn. The server replays
  friends' presence on connect, so the map is never blank.
- **Memoised** map and rows (`React.memo`); the server already coalesces the
  presence stream, so the UI stays smooth all day.

## The library integration

`src/services/geolocation.ts` is the crux:

```ts
BackgroundGeolocation.ready({
  distanceFilter: 25, stopTimeout: 5,          // battery-friendly all-day sharing
  url: `${API_URL}/api/v1/tracking/batch`,
  httpRootProperty: 'location',
  batchSync: true, autoSync: true, autoSyncThreshold: 5,
  authorization: { strategy: 'Bearer', accessToken: token },
  notification: { title: 'Nearby', text: 'Sharing your location with friends' },
});
```

Places are mirrored to the device with `addGeofences` (identifier = the server
place id), so an "arrived at Home" crossing uploads with `event: 'geofence'` and
is fanned out to friends even while the app is backgrounded. **Ghost mode** is a
server call only — the device keeps tracking so resuming is instant; the server
hides the position from friends.

## Run it

Needs a **dev build** (the library has native code — Expo Go won't work) and the
server running (`../server`, on port 4100).

```sh
npm install
# point the app at your machine if testing on a physical device:
# echo "EXPO_PUBLIC_API_URL=http://<your-ip>:4100" > .env
npx expo run:ios      # or: npx expo run:android
```

### Demo flow (two instances)

1. Instance A: sign in as `alice`. Instance B: sign in as `bob`.
2. On A, add `bob` by handle. On B, accept the request.
3. Grant "Allow all the time" when prompted. Watch each other move; add a place
   and cross it to see an "arrived" event; flip the **ghost** switch to pause.

(Or run the server's `npm run simulate` to drive a second friend headlessly and
use only one app instance here.)

## Live Activity / Dynamic Island

Out of scope for this example to keep it focused. The pattern — an opt-in iOS
extension the app owns, with the library staying UI-less — is scaffolded in the
food-delivery example's [`live-activity/`](../../food-delivery/app/live-activity).
