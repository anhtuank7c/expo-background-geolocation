# The motion state machine

> **English** and [Tiếng Việt](state-machine.vi.md). English is the primary version; the Vietnamese file is a secondary translation.

The one idea that makes background tracking affordable.

![Motion state machine: the STOPPED, MOVING and STATIONARY states, the per-fix pipeline, and the elastic distance filter](../diagrams/exports/motion-state-machine.png)

## The problem

Continuous GPS costs roughly 10-25% of a phone battery per hour. A naive
tracker keeps it on for the whole session. But a tracked device is stationary
most of the time (parked, indoors, asleep), and a stationary device produces no
information for that battery spend.

## The design

Two states. Hardware runs in one of them.

```
                       stationary geofence EXIT
                     ┌─────────────────────────────┐
                     │  (or activity != STILL      │
                     │   above minimumConfidence)  │
                     ▼                             │
   ┌──────────────────────┐        ┌───────────────┴──────┐
   │        MOVING        │        │     STATIONARY       │
   │                      │───────▶│                      │
   │ • GPS on             │ speed  │ • GPS off            │
   │ • distanceFilter,    │ below  │ • one OS geofence    │
   │   scaled by speed    │ thresh │   at the last fix    │
   │ • locations recorded │ for    │ • activity updates   │
   │                      │ stop-  │ • significant-change │
   │                      │ Timeout│   backstop (iOS)     │
   └──────────────────────┘        └──────────────────────┘
```

In `STATIONARY` the only thing running is a single OS-level region monitor,
serviced by hardware the OS already polls for its own purposes. Marginal cost:
approximately zero.

## Transitions

**MOVING → STATIONARY.** Each incoming fix is checked against
`stopSpeedThreshold` (default 0.8 m/s). The first sub-threshold fix starts a
timer; `stopTimeout` minutes of continuous sub-threshold movement commits the
transition. Any faster fix resets the timer.

A 30-second ticker (`onTick`) exists because the interesting case is the one
where fixes *stop arriving*: a device that goes still indoors often produces no
further updates at all, so a purely fix-driven timer would never fire.

When speed is unavailable (common indoors, and CoreLocation reports `-1`),
speed is inferred from displacement over elapsed time between fixes.

**STATIONARY → MOVING.** Either signal wakes it:

- the stationary geofence reports an exit (authoritative, can lag minutes)
- activity recognition reports non-`still` above `minimumActivityConfidence`
  (fast, occasionally wrong)

`stopDetectionDelay` can hold a confirmed exit for N minutes, to suppress GPS
jitter at the region boundary. Default 0.

## The elastic distance filter

A fixed `distanceFilter` samples at a rate proportional to speed, which is
backwards. Walking at 1.4 m/s with a 10m filter yields a fix every ~7s. Driving
at 28 m/s yields one every ~0.4s, far more than any consumer needs, and it
dominates battery and payload size.

So the filter is scaled by speed and snapped to a multiple of the base value:

```
if speed <= 5 m/s:  filter = distanceFilter
else:               filter = distanceFilter × round((speed / 5) × elasticityMultiplier)
                    capped at distanceFilter × 20
```

`elasticityMultiplier = 0` disables it. The curve is a heuristic, not physics.
Tune it against your own traces.

## Odometer jitter rejection

Each fix adds its distance from the previous one to the odometer, but **only if
that distance exceeds the mean of the two fixes' accuracies**. Without this
guard, a phone sitting on a desk accumulates kilometres from GPS noise. It is a
two-line check and it is the difference between a usable odometer and a
meaningless one.

## iOS 17+: the platform now does part of this

The design above is written for a world where the app controls the location hardware
directly. On iOS that is no longer the best-practice assumption.

`CLLocationUpdate.liveUpdates` (iOS 17+) **pauses itself while the device is stationary and
resumes on its own**, and can relaunch a terminated app in the background when updates are
ready. iOS 18 additionally pauses and resumes `liveUpdates` around background transitions
when the app has not requested background usage. That is the same job as the MOVING ↔
STATIONARY machine above, done by code with access to sensor fusion we cannot see.

So on iOS the machine's role should tier by deployment target:

| Target | Who controls the hardware | What the machine still owns |
|---|---|---|
| iOS 18+ | `CLLocationUpdate.liveUpdates` + `CLServiceSession(.always)` | elastic `distanceFilter`, accuracy gate, odometer, persistence, sync, geofence policy |
| iOS 17 | `liveUpdates` + `CLBackgroundActivitySession` | same |
| iOS 15-16 | this machine, as written | everything |

On the first two tiers the machine demotes from *hardware controller* to *policy engine*.
Stop detection largely stops being our problem, which removes the hardest thing to tune on
iOS, and a good deal of code.

The Android half keeps the full machine. There is no platform equivalent: FusedLocationProvider
will deliver updates indefinitely at whatever rate it is asked for, and nothing turns it off
when the device parks. Stop detection on Android is ours to own.

This is the asymmetry that makes "the two state machines are twins" a rule with an asterisk:
the *policy* halves must stay identical, while the hardware-control half becomes
iOS-15-16-only. When implementing the tiering, keep the policy code in the shared shape and
guard only the effect execution.

## What the defaults are not

The defaults in `Config` are plausible starting points, not validated values:

| Setting | Default | Trade-off |
|---|---|---|
| `stationaryRadius` | 150m | Smaller reacts faster, false-triggers on jitter. Below 100m is unreliable on both platforms |
| `stopTimeout` | 5 min | Shorter saves battery, risks cutting a trip at a long traffic light |
| `stopSpeedThreshold` | 0.8 m/s | Below slow walking. Too high and a slow walker is read as stopped |
| `locationAccuracyFilter` | 100m | Looser admits fixes that corrupt the odometer; tighter discards usable urban fixes |
| `minimumActivityConfidence` | 50 | Lower wakes faster and more often; higher misses trip starts |

Tuning these across device models, OEM power managers and real movement patterns
is the actual work of this library, and it is never finished. The code above is
the easy part.
