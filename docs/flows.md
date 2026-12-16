# Operational flows

> **English** and [Tiếng Việt](flows.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

Narrative companions to `diagrams/expo-background-geolocation.drawio`. Each section names
the diagram page that shows it.

---

## 1. Cold start with tracking previously enabled

> Page: **Layer architecture**, **Android process lifecycle**, **iOS tiered strategy**

The important property: tracking resumes without waiting for JavaScript.

**Android.** The process may be created by the launcher, by `TransitionReceiver`, by
`BootReceiver`, or by the system recreating `TrackingService` after a kill. Whichever it
is, that entry point calls `TrackingController.requireInit(context)` first. Init loads
config from SharedPreferences, opens SQLite, calls `store.releaseAll()` to reclaim any
batch a crash left locked, and restores `motionState` and `odometer`. Only then does the
entry point do its own work.

**iOS.** `BackgroundGeolocationAppDelegate` runs on
`didFinishLaunchingWithOptions`. If `launchOptions[.location]` is present the app was
launched *because of* a location event, so the controller is initialised immediately;
`resumeAfterRelaunch()` then restarts the mechanism matching the restored state:
`liveUpdates`/`startUpdatingLocation` for `moving`, significant-change monitoring for
`stationary`. If the controller waited for the JS bundle, the event that caused the launch
could be gone.

When JS does load, `ready()` is called, config is merged, and `OnCreate` attaches the
event sink. Anything recorded before that point is already in SQLite.

---

## 2. `start()` → first fix → steady state

> Page: **Motion state machine**

1. JS calls `start()`. The controller sets `enabled`, checks foreground permission, and on
   Android starts `TrackingService` (foreground service + notification).
2. `machine.start()` returns `MOVING` unconditionally. There is no fix yet, and a
   stationary geofence cannot be placed without one, so the first stop-detection cycle
   settles it within `stopTimeout`.
3. `StartLocationUpdates` → `LocationEngine` configures accuracy, distance filter and
   activity type and starts updates.
4. Each fix enters `machine.onLocation(fix)`:
   - **accuracy gate**: discard if `accuracy > locationAccuracyFilter`. A 500m fix is
     worse than no fix; it corrupts the odometer and can false-trigger stop detection.
   - **odometer**: add the distance from the previous fix, but only if it exceeds the mean
     of the two fixes' accuracies. Without that guard a phone on a desk accrues kilometres.
   - **record**: `RecordLocation` effect → SQLite → `location` event → maybe sync.
   - **stop detection**: compare speed (reported, or inferred from displacement) against
     `stopSpeedThreshold`.
   - **elasticity**: if speed changed materially, re-arm updates with a new
     `effectiveDistanceFilter`.

---

## 3. Going stationary

> Page: **Motion state machine**

The first sub-threshold fix starts the stop timer. `stopTimeout` minutes of continuous
sub-threshold movement commits the transition; any faster fix resets it.

A 30-second ticker calls `machine.onTick()` because the interesting case is the one where
fixes *stop arriving*. A device that goes still indoors often produces no further updates
at all, so a purely fix-driven timer would never fire.

On commit, the machine emits:

1. `StopLocationUpdates`: the hardware goes off. This is where the battery saving is.
2. `SetStationaryGeofence(lat, lon, stationaryRadius)`: anchored on the last fix.
   On iOS the controller also starts significant-change monitoring as a backstop.
3. `EmitMotionChange(false, anchor)` → `motionchange` event; Android also swaps the
   notification text.

Note what does **not** happen on Android: the foreground service is not stopped. See
`architecture.md` for why that restart path is a trap.

If there is no `lastFix`, the transition is refused and the machine stays `MOVING`: a
stationary geofence with no centre is not a thing.

---

## 4. Waking from stationary

> Page: **Android process lifecycle**

Two independent signals, because each has a failure mode the other covers.

**Geofence exit**: authoritative but slow; region notification latency is typically
minutes. On Android the OS delivers a broadcast to `TransitionReceiver`, which may be
starting the process from scratch. On iOS the delegate receives `didExitRegion`.

**Activity recognition**: fast but occasionally wrong. A non-`still` activity above
`minimumActivityConfidence` while stationary wakes tracking without waiting for the fence.

Either way the machine runs `evaluateExit`, which honours `stopDetectionDelay` (hold the
exit for N minutes to suppress boundary jitter; default 0 = act immediately), then
transitions to `MOVING`: clear the fence, start updates, emit `motionchange`.

On Android, `onStationaryExit()` also calls `TrackingService.start()`, because if the
process was just created by the broadcast there is no service yet. This is the step that
requires `ACCESS_BACKGROUND_LOCATION`: without it the platform refuses to create a
`location`-type foreground service from the background, and tracking stops here.

---

## 5. Location → persistence → upload

> Page: **Sync pipeline**

![Sync pipeline: a fix through the accuracy gate, odometer, SQLite, a claimed batch, the POST, and delete or release](../diagrams/exports/sync-pipeline.png)

```
fix ──▶ accuracy gate ──▶ odometer ──▶ state machine
                                           │
                                 RecordLocation effect
                                           │
                        ┌──────────────────┴──────────────────┐
                        ▼                                     ▼
                  SQLite insert                      emit "location" to JS
                  + prune(config)                    (or HeadlessDispatcher)
                        │
                  maybeSync()  ── url set? autoSync? count ≥ threshold? ──┐
                                                                          ▼
                                            Android: WorkManager unique work
                                            iOS:     SyncService + bg task assertion
                                                                          │
                                                    claimBatch(limit) ◀───┘
                                                          │
                                                       POST
                                          ┌───────────────┼───────────────┐
                                     2xx  ▼          drop status ▼        ▼ other
                                   delete(uuids)   delete(uuids)    release(uuids)
                                          │               │          + retry later
                                          └──── loop until queue drains
```

Persistence happens before emission, and unconditionally. If no JS is listening the record
is still queued. That is what makes the headless dispatcher (implemented, not yet verified on
a device) a cosmetic gap rather than a data-loss bug.

The claim/release protocol means a crash at any point loses nothing and duplicates nothing.
`releaseAll()` on init recovers rows a crash left locked.

`httpDropStatuses` (default `401, 403, 404, 410, 422`) are treated as permanent for that
payload and the record is deleted. Otherwise one poisoned record wedges the whole queue
forever.

---

## 6. Geofence events

> Page: **Geofence paging**

![Geofence paging: monitor the N nearest geofences plus one enclosing proximity fence, and re-page on proximity-fence exit](../diagrams/exports/geofence-paging.png)

User geofences live in SQLite and are re-registered with the OS on `start()`, on boot, and
after a process restart, because the registry survives reboot but OS registration may not.

On a transition the controller looks the geofence up in SQLite (the OS callback carries only
an identifier), attaches a location (Android gets one from the event, iOS takes a single
fix, since region callbacks carry none), persists a geofence-tagged record and emits
`geofence`.

**The paging gap.** Android monitors at most 100 regions and iOS 20, one of which is
reserved for the stationary fence. Apps may want thousands. The planned design, marked
`TODO(paging)` in both `GeofenceEngine`s:

1. keep every geofence in SQLite
2. monitor the N nearest to the current position
3. add one large *proximity* fence enclosing that set
4. on exiting the proximity fence, recompute the nearest N, re-register, and emit
   `geofenceschange` with the `on`/`off` split

Until that exists, geofences past the cap are inactive: iOS logs a warning, Android
silently truncates.

---

## 7. Permission request

> Page: **Permission flow**

![Permission flow: Android's two prompts in their required order, and iOS's single immediately-resolved call](../diagrams/exports/permission-flow.png)

**Android** is two prompts and must be in this order:

1. in-app **prominent disclosure**: required by Google Play *before* the runtime prompt,
   in normal use rather than behind a settings menu
2. `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`
3. only if granted, and only on API 29+: `ACCESS_BACKGROUND_LOCATION` as a **separate**
   prompt. Requesting both at once gets the background one silently dropped.
4. resolve with the combined result: `Always` if background granted, `WhenInUse` if only
   foreground, `Denied` otherwise

**iOS** resolves with the current authorization immediately rather than awaiting the
delegate, because iOS does not re-prompt once answered and awaiting would deadlock. Apps
observe the real transition through `providerchange`. The WhenInUse→Always upgrade prompt
can be shown only once per install, so `requestAuthorization(always:)` is deliberate about
when it escalates.

---

## 8. `stop()` and termination

`stop()` clears `enabled`, stops updates and activity monitoring, clears the stationary
fence, removes user geofences from OS monitoring, cancels the ticker, stops the foreground
service and persists the final state.

**Android task removal**: `onTaskRemoved` fires when the user swipes the app away.
`stopOnTerminate` decides whether tracking stops. The queue is untouched either way, so
anything unsynced uploads on the next session.

**iOS termination**: force-quit ends tracking. Core Location's relaunch for
significant-change, visits and region monitoring is the only automatic route back, it
requires `Always`, and on iOS 26 there are credible reports it no longer happens at all.
See `platform-compliance.md`.
