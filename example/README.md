# Example app

```sh
# from the repo root
npm install
cd example
npm install
npx expo run:android     # or: npx expo run:ios
```

Expo Go will not work — the module has native code, so a development build is
required.

What to exercise, in order:

1. **Start** → grant permissions → confirm `location` events while walking
2. Stand still for `stopTimeout` minutes → confirm `motionchange STATIONARY`
   and that location events stop entirely
3. Walk past `stationaryRadius` (150m) → confirm it wakes back to `MOVING`
4. Background the app and repeat 1–3
5. Android: `adb shell am kill com.example.bggeo`, then walk — the geofence
   should start the process again
6. iOS: force-quit from the app switcher and walk 1km — see the force-quit
   caveat in the root README before expecting anything here
