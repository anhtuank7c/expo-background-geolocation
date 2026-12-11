# Food-delivery app (Expo)

The mobile half of the example: one Expo app that runs as either the **driver**
(streams background location via `expo-background-geolocation`) or the
**customer** (watches the driver live on a map with an ETA). State is managed
with **Redux Toolkit**; live updates arrive over Socket.IO.

> ⚠️ **Device-verified: not yet.** This app **typechecks** against the real
> toolchain (`tsc` passes with Expo 58 / RN 0.88 / Redux Toolkit / MapLibre /
> the library's own types), but it has **not** been built or run on a
> device/simulator in this repo. Treat the native paths as written-but-unrun
> until you do `npx expo run:ios` / `run:android`.

The map is **MapLibre + OpenStreetMap** (OpenFreeMap's hosted `liberty` style),
so there is **no Google/Apple Maps API key to configure** on either platform —
same setup as the [Nearby example](../../nearby/app/README.md#maps--openstreetmap-no-api-key).

## Architecture (Redux Toolkit)

```
src/
  store/
    index.ts           configureStore: auth + tracking slices, RTK Query, socket middleware
    api.ts             RTK Query — server cache, dedup, tag invalidation, bearer injected from state
    authSlice.ts       the session (the driver's token → the library's authorization)
    trackingSlice.ts   latest snapshot per order id (normalised; isolates re-renders)
    socketMiddleware.ts one long-lived Socket.IO connection → dispatches tracking:update
    hooks.ts           typed useAppDispatch / useAppSelector
  services/geolocation.ts  configures + starts the library for the driver
  components/          TrackingMap (MapLibre / OpenStreetMap), EtaBanner  (both memoised)
  screens/             RoleScreen, DriverScreen, CustomerScreen
App.tsx                Provider + role-based screen switch
```

### Performance choices

- **RTK Query** caches server reads and dedups requests; the live socket feed
  writes into a separate normalised slice, so a map following one order isn't
  re-rendered by traffic for another.
- **One socket, owned by middleware** — not a component effect — so it survives
  re-renders and screen switches without reconnect churn.
- **Memoised** map and banner (`React.memo`) re-render only when their snapshot
  changes; the server already throttles the stream, so the UI stays smooth.

## The library integration (driver)

`src/services/geolocation.ts` is the crux:

```ts
BackgroundGeolocation.ready({
  url: `${API_URL}/api/v1/tracking/batch`,
  httpRootProperty: 'location',
  batchSync: true, autoSync: true, autoSyncThreshold: 5,
  authorization: { strategy: 'Bearer', accessToken: token },
  notification: { title: 'Delivery in progress', text: '…' },
});
```

The same JWT authenticates both the REST calls and the location uploads.

## Run it

Needs a **dev build** (the library has native code — Expo Go won't work) and the
server running (`../server`).

```sh
npm install
# point the app at your machine if testing on a physical device:
# echo "EXPO_PUBLIC_API_URL=http://<your-ip>:4000" > .env
npx expo run:ios      # or: npx expo run:android
```

### Demo flow (two instances)

1. **Driver** instance: choose *I'm the driver* → *Go online* (grant "Allow all
   the time"). Copy the driver id shown.
2. **Customer** instance: choose *I'm the customer* → *Place demo order* → paste
   the driver id → *Assign*. Watch the driver move with a live ETA.

(Or drive the driver side headlessly with the server's `npm run simulate` and use
only the customer instance here.)

## Live Activity / Dynamic Island

See [`live-activity/`](./live-activity) — an opt-in iOS extension point with the
Swift scaffold and wiring notes. The library stays UI-less; the app owns its
Live Activity.
