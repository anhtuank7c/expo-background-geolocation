"""Regenerates expo-background-geolocation.drawio.

Usage:  python3 generate.py

Edit this file, not the .drawio, for structural changes; open the .drawio in
draw.io / diagrams.net for cosmetic tweaks (and then fold them back here).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from drawio import *  # noqa: F403

pages = []

# ───────────────────────────────── 1. Layer architecture
p = Page("Layer architecture", 1169, 920)
p.text("expo-background-geolocation — layer architecture", 40, 18, 760, 28)
p.text("Each layer may only call downward. The orchestration layer outlives the two above it.",
       40, 44, 900, 20, SUB)

p.lane("1 · Application", 40, 76, 1090, 66)
app = p.node("App code — imports only the TypeScript facade", 60, 106, 1050, 32, BOX + GREY)

p.lane("2 · TypeScript (src/) — no state, no decisions beyond validation", 40, 152, 1090, 76)
ts_idx  = p.node("index.ts\nBackgroundGeolocation facade · validation · subscriptions", 60, 182, 420, 40, BOX + BLUE)
ts_typ  = p.node("types.ts\nConfig · Location · events", 500, 182, 260, 40, BOX + BLUE)
ts_bind = p.node("BackgroundGeolocationModule.ts\nrequireNativeModule binding", 780, 182, 330, 40, BOX + BLUE)

p.text("ANDROID", 80, 238, 200, 18, SUB + "fontStyle=1;")
p.text("iOS", 620, 238, 200, 18, SUB + "fontStyle=1;")

p.lane("3 · Native module façade — DISPOSABLE: destroyed with the React context", 40, 260, 1090, 76)
mod_a = p.node("BackgroundGeolocationModule.kt\nExpo DSL only — no logic", 80, 290, 420, 38, BOX + PURPLE)
mod_i = p.node("BackgroundGeolocationModule.swift\nExpo DSL only — no logic", 620, 290, 420, 38, BOX + PURPLE)

p.lane("4 · Orchestration — SINGLETON: survives JS teardown and process restart", 40, 352, 1090, 152)
ctl_a = p.node("TrackingController.kt  (object)", 80, 384, 420, 36, BOX + ORANGE)
ctl_i = p.node("TrackingController.swift  (shared)", 620, 384, 420, 36, BOX + ORANGE)
sm_a  = p.node("MotionStateMachine.kt\npure · injectable clock · returns Effect list", 80, 440, 420, 46, BOX + GREEN)
sm_i  = p.node("MotionStateMachine.swift\ntwin — change both together", 620, 440, 420, 46, BOX + GREEN)

p.lane("5 · Engines & stores — dumb: start/stop and forward, no policy", 40, 520, 1090, 174)
le_a = p.node("LocationEngine.kt", 60, 552, 200, 34)
ge_a = p.node("GeofenceEngine.kt", 280, 552, 200, 34)
st_a = p.node("LocationStore.kt", 60, 600, 200, 40, STORE + YELLOW)
sw_a = p.node("SyncWorker.kt", 280, 600, 200, 40)
sv_a = p.node("TrackingService.kt — foreground service, stays up all session", 60, 652, 420, 32, BOX + ORANGE)
le_i = p.node("LocationEngine.swift", 620, 552, 200, 34)
ge_i = p.node("GeofenceEngine.swift", 840, 552, 200, 34)
st_i = p.node("LocationStore.swift", 620, 600, 200, 40, STORE + YELLOW)
sv_i = p.node("SyncService.swift", 840, 600, 200, 40)
ad_i = p.node("BackgroundGeolocationAppDelegate.swift — background-relaunch entry", 620, 652, 420, 32, BOX + ORANGE)

p.lane("6 · Platform APIs", 40, 710, 1090, 76)
os_a = p.node("FusedLocationProvider · GeofencingClient · ActivityRecognition · WorkManager · SQLite",
              60, 740, 420, 38, BOX + GREY)
os_i = p.node("CoreLocation · CMMotionActivityManager · URLSession · sqlite3",
              620, 740, 420, 38, BOX + GREY)

p.edge(app, ts_idx, "", E, exit_=("0.2", "1"), entry=("0.3", "0"))
p.edge(ts_idx, ts_bind)
p.edge(ts_bind, mod_a, "", E, exit_=("0.2", "1"))
p.edge(ts_bind, mod_i, "", E, exit_=("0.8", "1"))
p.edge(mod_a, ctl_a, "delegates")
p.edge(mod_i, ctl_i, "delegates")
p.edge(ctl_a, sm_a, "observations ▸ ◂ Effects")
p.edge(ctl_i, sm_i, "observations ▸ ◂ Effects")
p.edge(sm_a, le_a, "", E, exit_=("0.15", "1"))
p.edge(sm_a, ge_a, "", E, exit_=("0.5", "1"))
p.edge(sm_i, le_i, "", E, exit_=("0.15", "1"))
p.edge(sm_i, ge_i, "", E, exit_=("0.5", "1"))
p.edge(le_a, os_a, "", E_DASH)
p.edge(le_i, os_i, "", E_DASH)
p.edge(sv_a, os_a, "", E_DASH)
p.edge(ad_i, ctl_i, "launchOptions[.location]", E_RED,
       exit_=("1", "0.5"), entry=("1", "0.5"), points=[(1110, 668), (1110, 402)])

p.node("Invariants\n"
       "1 · No tracking logic in layer 3 — it dies with the React context.\n"
       "2 · Layers 4–5 hold nothing durable in memory: config/state → SharedPreferences · UserDefaults; "
       "queue + geofence registry → SQLite.\n"
       "3 · The two MotionStateMachine files are twins. Change both in one commit, or neither.\n"
       "4 · The Android foreground service is NOT stopped while stationary — the hardware is.",
       40, 800, 1090, 92, NOTE + YELLOW)
pages.append(p)

# ───────────────────────────────── 2. Motion state machine
p = Page("Motion state machine", 1169, 820)
p.text("Motion state machine — the battery mechanism", 40, 18, 700, 28)
p.text("Identical on both platforms. Pure: no platform APIs, injectable clock, returns Effects for the caller to perform.",
       40, 44, 1000, 20, SUB)

s_stop = p.node("STOPPED", 70, 170, 170, 70, STATE + GREY)
s_move = p.node("MOVING\nlocation hardware ON", 410, 160, 230, 90, STATE + GREEN)
s_stat = p.node("STATIONARY\nlocation hardware OFF", 830, 160, 230, 90, STATE + BLUE)

p.edge(s_stop, s_move, "start()  →  always MOVING first\n(no fix yet ⇒ no fence possible)")
p.edge(s_move, s_stat, "speed < stopSpeedThreshold\nfor stopTimeout\n(fix-driven or onTick)", E_GRN)
p.edge(s_stat, s_move, "geofence EXIT  (held for stopDetectionDelay)\nOR  activity ≠ still ≥ minimumActivityConfidence",
       E_RED, exit_=("0.5", "1"), entry=("0.5", "1"), points=[(945, 300), (525, 300)])
p.edge(s_move, s_stop, "stop()", E_DASH, exit_=("0.5", "0"), entry=("0.5", "0"),
       points=[(525, 120), (155, 120)])
p.edge(s_stat, s_stop, "stop()", E_DASH, exit_=("0.5", "0"), entry=("0.8", "0"),
       points=[(945, 90), (206, 90)])

p.node("Effects emitted on entering MOVING\n"
       "• ClearStationaryGeofence\n"
       "• StartLocationUpdates(effectiveDistanceFilter)\n"
       "• EmitMotionChange(true, lastFix)",
       370, 330, 300, 86, NOTE + GREEN)
p.node("Effects emitted on entering STATIONARY\n"
       "• StopLocationUpdates   ← the battery saving\n"
       "• SetStationaryGeofence(lastFix, stationaryRadius)\n"
       "• EmitMotionChange(false, anchor)\n"
       "Refused if lastFix is null — stays MOVING.",
       790, 330, 310, 100, NOTE + BLUE)

p.lane("onLocation(fix) — the per-fix pipeline while MOVING", 40, 460, 1090, 150)
f1 = p.node("accuracy gate\naccuracy > locationAccuracyFilter\n⇒ discard", 60, 494, 190, 64, BOX + RED)
f2 = p.node("odometer\n+= distance, only if\n> mean(accuracy₁, accuracy₂)", 280, 494, 200, 64, BOX + WHITE)
f3 = p.node("RecordLocation\nSQLite ▸ prune ▸ emit ▸ maybeSync", 510, 494, 210, 64, BOX + YELLOW)
f4 = p.node("stop detection\nspeed (reported, else inferred\nfrom displacement)", 750, 494, 200, 64, BOX + GREEN)
f5 = p.node("elasticity\nre-arm updates if the\nfilter changed", 980, 494, 130, 64, BOX + BLUE)
p.edge(f1, f2); p.edge(f2, f3); p.edge(f3, f4); p.edge(f4, f5)

p.node("Elastic distanceFilter — why\n"
       "A fixed filter samples proportionally to speed, which is backwards: walking at 1.4 m/s with a 10 m filter gives a fix every ~7 s; "
       "driving at 28 m/s gives one every ~0.4 s.\n\n"
       "if speed ≤ 5 m/s      →  filter = distanceFilter\n"
       "else                          →  filter = distanceFilter × round((speed / 5) × elasticityMultiplier),  capped at ×20\n\n"
       "elasticityMultiplier = 0 disables it. The curve is a heuristic — tune against real traces.",
       40, 630, 540, 150, NOTE + BLUE)
p.node("The onTick() escape hatch\n"
       "A 30-second ticker calls onTick() because the interesting case is the one where fixes STOP ARRIVING. "
       "A device that goes still indoors often produces no further updates at all, so a purely fix-driven "
       "stop timer would never fire.\n\n"
       "iOS 17+ note: CLLocationUpdate.liveUpdates pauses and resumes itself while stationary, so on those "
       "tiers this machine demotes from hardware controller to policy engine. See page “iOS tiered strategy”.",
       600, 630, 530, 150, NOTE + ORANGE)
pages.append(p)


# ───────────────────────────────── 3. Android process lifecycle
p = Page("Android process lifecycle", 1169, 1000)
p.text("Android process lifecycle and the wake-up path", 40, 18, 760, 28)
p.text("The whole architecture is shaped by one rule: a location-type foreground service cannot be CREATED "
       "while the app is in the background unless ACCESS_BACKGROUND_LOCATION is granted.",
       40, 44, 1060, 32, SUB)

p.lane("Process alive — app was in the foreground when tracking started", 40, 86, 1090, 250)
a1 = p.node("App visible\nuser taps “Start”", 70, 120, 180, 50, BOX + GREEN)
a2 = p.node("BackgroundGeolocation.start()", 290, 120, 220, 50, BOX + BLUE)
a3 = p.node("TrackingService.start()\nstartForeground(…, TYPE_LOCATION)", 550, 116, 250, 58, BOX + ORANGE)
a4 = p.node("MOVING\nFusedLocationProvider delivering", 850, 116, 230, 58, BOX + GREEN)
p.edge(a1, a2); p.edge(a2, a3); p.edge(a3, a4)

a5 = p.node("stop detection commits\n→ STATIONARY", 850, 220, 230, 50, BOX + BLUE)
a6 = p.node("removeLocationUpdates()\nhardware OFF", 580, 220, 220, 50, BOX + BLUE)
a7 = p.node("GeofencingClient:\nstationary fence, EXIT only", 290, 216, 240, 58, BOX + PURPLE)
p.edge(a4, a5, "", E, exit_=("0.5", "1"), entry=("0.5", "0"))
p.edge(a5, a6); p.edge(a6, a7)

p.node("Foreground service STAYS UP.\nThis is deliberate — see the red gate below.",
       70, 212, 190, 62, NOTE + ORANGE)

p.lane("Process may be killed here — memory pressure, OEM battery manager, user swipe", 40, 350, 1090, 86)
k1 = p.node("Process dead\nno JS, no Activity, no service", 70, 382, 250, 42, BOX + RED)
k2 = p.node("SharedPreferences: config · enabled · motionState · odometer\n"
            "SQLite: location queue · geofence registry", 400, 378, 480, 50, STORE + YELLOW)
p.edge(k1, k2, "everything needed survives here", E_DASH)

p.lane("Wake path — the OS starts the process, not the user", 40, 450, 1090, 300)
w1 = p.node("Device leaves the\nstationary fence", 70, 486, 190, 50, BOX + PURPLE)
w2 = p.node("OS broadcast →\nTransitionReceiver", 300, 486, 200, 50, BOX + PURPLE)
w3 = p.node("TrackingController\n.requireInit(context)\nload prefs + open SQLite", 540, 480, 220, 62, BOX + ORANGE)
w4 = p.node("onStationaryExit()\nmachine → MOVING", 800, 486, 200, 50, BOX + GREEN)
p.edge(w1, w2); p.edge(w2, w3); p.edge(w3, w4)

gate = p.node("ACCESS_BACKGROUND_LOCATION\ngranted?", 760, 580, 280, 70, DEC + RED)
p.edge(w4, gate, "", E, exit_=("0.5", "1"), entry=("0.5", "0"))
g_yes = p.node("TrackingService.start()\ntracking resumes", 520, 590, 200, 50, BOX + GREEN)
g_no  = p.node("ForegroundServiceStartNotAllowedException\n→ emit locationerror, tracking STOPS HERE", 480, 672, 400, 50, BOX + RED)
p.edge(gate, g_yes, "yes", E_GRN, exit_=("0", "0.5"), entry=("1", "0.5"))
p.edge(gate, g_no, "no", E_RED, exit_=("0.5", "1"), entry=("1", "0.5"))
p.edge(g_yes, a4, "", E_DASH, exit_=("0.5", "0"), entry=("0.2", "1"),
       points=[(620, 460), (896, 460)])

b1 = p.node("Device boot /\napp update", 70, 672, 190, 50, BOX + GREY)
b2 = p.node("BootReceiver\nstartOnBoot?", 300, 672, 150, 50, BOX + GREY)
p.edge(b1, b2)
p.edge(b2, gate, "runs in the background —\nsame gate applies", E_DASH,
       exit_=("1", "0.5"), entry=("0.5", "1"), points=[(900, 760)])

p.node("Consequences to keep in mind\n"
       "• Stopping the service while stationary and restarting it on the fence exit is the obvious design and it is a trap: "
       "without background-location permission the restart is refused and tracking dies silently.\n"
       "• Battery saving comes from removeLocationUpdates(), not from stopping the service. An idle foreground service with "
       "no wakelock and no location request costs almost nothing.\n"
       "• Everything on the wake path must work with eventSink == null. Persist first, emit second.\n"
       "• START_STICKY + stopWithTask=false lets the OS recreate the service; the controller rebuilds from persisted state, "
       "so nothing needs to travel in the Intent.",
       40, 768, 1090, 120, NOTE + YELLOW)
pages.append(p)

# ───────────────────────────────── 4. iOS tiered strategy
p = Page("iOS tiered strategy", 1169, 990)
p.text("iOS — tier by deployment target", 40, 18, 700, 28)
p.text("Apple moved most of the stationary/moving problem into the platform. The tiering seam (LocationDriver / "
       "RegionMonitor) is implemented in slices 1a–3a: on iOS 17+ the state machine demotes from hardware controller "
       "to policy engine. The iOS 17/18 paths compile but are UNVERIFIED on device — see roadmap M1.", 40, 44, 1060, 32, SUB)

cols = [("iOS 18+", 235, GREEN), ("iOS 17", 545, BLUE), ("iOS 16.4 – 16.x", 855, GREY)]
rows = ["Hardware control", "Authorization", "Region monitoring", "Stop detection owned by"]
cells = [
    ["CLLocationUpdate.liveUpdates (self-pausing)\n→ LiveUpdatesDriver\n(written; UNVERIFIED on device)",
     "CLServiceSession(.always)\nheld by LiveUpdatesDriver\n(slice 3, wired; UNVERIFIED)",
     "CLMonitor → CLMonitorRegionMonitor\n(written; UNVERIFIED on device)",
     "the platform"],
    ["CLLocationUpdate.liveUpdates\n+ CLBackgroundActivitySession\n→ LiveUpdatesDriver (written; UNVERIFIED)",
     "implicit session\n(no CLServiceSession needed)",
     "CLMonitor → CLMonitorRegionMonitor\n(written; UNVERIFIED on device)",
     "the platform"],
    ["CLLocationManager\n.startUpdatingLocation()\n→ LocationEngine",
     "requestAlwaysAuthorization()",
     "CLCircularRegion\n→ GeofenceEngine",
     "MotionStateMachine"],
]
p.text("", 40, 86, 1090, 1, SUB)
for ri, rname in enumerate(rows):
    p.text(rname, 40, 132 + ri * 92, 180, 60, SUB + "fontStyle=1;verticalAlign=middle;")
for ci, (cname, cx, ccol) in enumerate(cols):
    p.node(cname, cx, 90, 290, 32, BOX + ccol)
    for ri in range(4):
        style = BOX + (ccol if ri == 3 else WHITE)
        p.node(cells[ci][ri], cx, 128 + ri * 92, 290, 70, style)

p.node("CLServiceSession (iOS 18+) — the constraint that bites\n"
       "It is the authorization mechanism, not a location API: `always` requires holding one, and you can only "
       "START holding one while the app is in the foreground. Apps that worked on iOS 17 and below saw geofence "
       "entry/exit become unreliable the moment iOS 18 shipped, with no code change.",
       40, 510, 530, 110, NOTE + RED)
p.node("CLMonitor gotchas — all learned the hard way\n"
       "• 20 monitored regions per app; past that you get `unmonitored` events.\n"
       "• Keep ONE long-lived named monitor. Recreating the same name too soon crashes:\n"
       "  “Monitor named … is already in use.”\n"
       "• Subscribe to CLMonitor.events exactly once per instance.\n"
       "• Notification latency is typically 3–5 minutes. The simulator is worse than a device.",
       600, 510, 530, 110, NOTE + ORANGE)

p.node("Force-quit is out of scope — and may be impossible now\n"
       "Only `Always` authorization lets iOS launch a terminated app, and only for the significant-change, visits and "
       "region-monitoring services. With `WhenInUse` the user must reopen the app. If Background App Refresh is off for "
       "the app, those events are not delivered at all.\n\n"
       "On iOS 26 there are credible developer reports that relaunch of a terminated app no longer happens at all — for "
       "significant-change and region monitoring alike. VERIFY THIS ON A REAL iOS 26 DEVICE before promising anything. "
       "The only remaining route is a CLLocationPushServiceExtension (APNs location push → separate extension process), "
       "which needs the com.apple.developer.location.push entitlement, an App Group, `Always`, and your own server. "
       "It is a pull model: no server, no location.",
       40, 638, 1090, 170, NOTE + RED)

p.node("Migration note: on the first two tiers the policy half of MotionStateMachine stays identical to Android "
       "(elastic filter, accuracy gate, odometer, persistence, sync). Only the effect EXECUTION is tiered. The twin "
       "input onPlatformStationary(isStationary:) carries the platform's pause/resume into that shared policy "
       "(set via platformManagesMotion); Android never calls it. Keep the twin-file rule holding.",
       40, 820, 1090, 46, NOTE + YELLOW)

p.node("Validated by Expo's own expo-location/next (SDK 58, beta)\n"
       "Expo's new location module is built on this exact stack — CLLocationUpdate.liveUpdates + "
       "CLBackgroundActivitySession, CLServiceSession(.always) on iOS 18+, significant-change relaunch only on its "
       "legacy CLLocationManager fallback — independent confirmation of the tiering above (roadmap #1). One deliberate "
       "divergence: expo-location/next DISCARDS CLLocationUpdate.isStationary and leaves pause/resume wholly to the OS; "
       "our LiveUpdatesDriver reads it (→ onPlatformStationary) so motionchange / the odometer segment / the wake audit "
       "row survive. Caveat: their background path creates CLServiceSession(.always) with NO foreground-start guard — "
       "see the red note above; keep our discipline.",
       40, 880, 1090, 96, NOTE + GREEN)
pages.append(p)


# ───────────────────────────────── 5. Sync pipeline
p = Page("Sync pipeline", 1169, 780)
p.text("Location → persistence → upload", 40, 18, 700, 28)
p.text("Persistence happens before emission, and unconditionally. If no JS is listening the record is still queued — "
       "which is why the unimplemented headless dispatcher is a cosmetic gap, not data loss.",
       40, 44, 1060, 32, SUB)

n1 = p.node("fix from\nLocationEngine", 60, 110, 150, 50, BOX + GREEN)
n2 = p.node("accuracy gate", 240, 110, 130, 50, BOX + RED)
n3 = p.node("odometer\n(jitter-rejected)", 400, 110, 150, 50)
n4 = p.node("MotionStateMachine\n→ RecordLocation effect", 580, 104, 220, 62, BOX + GREEN)
p.edge(n1, n2); p.edge(n2, n3); p.edge(n3, n4)

db = p.node("SQLite  locations\nuuid · timestamp · coords · locked", 300, 220, 300, 56, STORE + YELLOW)
em = p.node("emit “location” to JS\n(or HeadlessDispatcher)", 680, 222, 240, 52, BOX + BLUE)
p.edge(n4, db, "insert + prune(config)", E, exit_=("0.3", "1"), entry=("0.7", "0"))
p.edge(n4, em, "", E, exit_=("0.8", "1"), entry=("0.5", "0"))

ms = p.node("maybeSync()\nurl set?  ·  autoSync?  ·  count ≥ autoSyncThreshold?", 280, 316, 340, 54, DEC + BLUE)
p.edge(db, ms, "", E, exit_=("0.5", "1"), entry=("0.5", "0"))

sa = p.node("Android\nWorkManager unique work\n(NetworkType.CONNECTED)", 100, 416, 240, 62, BOX + ORANGE)
si = p.node("iOS\nSyncService + beginBackgroundTask\nassertion (~30 s)", 560, 416, 260, 62, BOX + ORANGE)
p.edge(ms, sa, "", E, exit_=("0", "0.5"), entry=("0.5", "0"))
p.edge(ms, si, "", E, exit_=("1", "0.5"), entry=("0.5", "0"))

cb = p.node("claimBatch(limit)\nSELECT … WHERE locked = 0\nUPDATE … SET locked = 1", 320, 520, 280, 68, BOX + YELLOW)
p.edge(sa, cb, "", E, exit_=("0.5", "1"), entry=("0", "0.5"))
p.edge(si, cb, "", E, exit_=("0.5", "1"), entry=("1", "0.5"))

post = p.node("POST  config.url", 380, 614, 160, 40, BOX + BLUE)
p.edge(cb, post)

ok   = p.node("2xx\n→ delete(uuids)", 100, 690, 180, 50, BOX + GREEN)
drop = p.node("status ∈ httpDropStatuses\n→ delete(uuids)", 320, 690, 220, 50, BOX + RED)
rel  = p.node("anything else\n→ release(uuids), retry later", 580, 690, 240, 50, BOX + ORANGE)
p.edge(post, ok,   "", E_GRN, exit_=("0.2", "1"), entry=("0.5", "0"))
p.edge(post, drop, "", E_RED, exit_=("0.5", "1"), entry=("0.5", "0"))
p.edge(post, rel,  "", E, exit_=("0.8", "1"), entry=("0.5", "0"))
p.edge(ok, cb, "loop until the queue drains", E_DASH,
       exit_=("0", "0.5"), entry=("0", "1"), points=[(60, 715), (60, 588)])

p.node("Why the claim/release protocol\n"
       "A crash at any point must lose nothing and duplicate nothing. Rows are claimed in one transaction before upload "
       "and deleted only on success. releaseAll() on init reclaims anything a crash left locked.\n\n"
       "Why drop statuses exist\n"
       "Default 401, 403, 404, 410, 422 are treated as permanent FOR THAT PAYLOAD. Without this one poisoned record "
       "wedges the entire queue behind it forever.\n\n"
       "Deferred: iOS URLSessionConfiguration.background, so a large backlog survives suspension. TODO(background-session).",
       860, 420, 270, 330, NOTE + YELLOW)
pages.append(p)

# ───────────────────────────────── 6. Geofence paging
p = Page("Geofence paging", 1169, 720)
p.text("Geofence paging  (“infinite geofencing”)  —  TODO(paging)", 40, 18, 760, 28)
p.text("The largest missing feature, and the main reason people pay for the commercial SDK. Fully achievable on open APIs.",
       40, 44, 1000, 20, SUB)

src = p.node("SQLite  geofences\nunbounded — thousands is fine", 60, 110, 260, 60, STORE + YELLOW)
cur = p.node("current position", 60, 206, 260, 40, BOX + GREEN)
calc = p.node("compute the N nearest\nN = platform cap − 1\n(one slot reserved for the stationary fence)",
              390, 118, 290, 86, BOX + BLUE)
p.edge(src, calc, "", E, exit_=("1", "0.5"), entry=("0", "0.3"))
p.edge(cur, calc, "", E, exit_=("1", "0.5"), entry=("0", "0.8"))

reg = p.node("register with the OS\nN nearest  +  ONE large proximity fence enclosing them",
             750, 118, 330, 86, BOX + PURPLE)
p.edge(calc, reg)

caps = p.node("Platform caps\niOS      20 regions\nAndroid  100 regions", 750, 230, 330, 70, NOTE + RED)

exitp = p.node("device EXITS the\nproximity fence", 750, 334, 330, 50, BOX + ORANGE)
p.edge(reg, exitp, "", E, exit_=("0.5", "1"), entry=("0.5", "0"), points=[(1110, 220), (1110, 320)])
p.edge(exitp, calc, "re-page", E_RED, exit_=("0", "0.5"), entry=("0.5", "1"),
       points=[(535, 359)])

emit = p.node("emit geofenceschange { on: [...], off: [...] }\nso JS mirrors what the OS is actually watching",
              390, 420, 420, 56, BOX + BLUE)
p.edge(calc, emit, "", E_DASH, exit_=("0.5", "1"), entry=("0.5", "0"),
       points=[(535, 240)])

p.node("geofenceProximityRadius\n"
       "The commercial SDK's equivalent knob; its default and minimum is 1000 m. Smaller radii re-page more often "
       "(battery, churn); larger radii risk the device crossing a geofence that is not currently monitored.",
       60, 420, 300, 110, NOTE + ORANGE)

p.node("Until this lands\n"
       "Geofences past the cap are simply not monitored. iOS logs a warning in GeofenceEngine.sync(); Android truncates "
       "silently in syncUserGeofences(). Both carry a TODO(paging) marker at the right spot. "
       "Build this BEFORE the batch of cheap config options in docs/parity.md — it is the differentiator.",
       60, 560, 1020, 76, NOTE + YELLOW)
pages.append(p)

# ───────────────────────────────── 7. Permission flow
p = Page("Permission flow", 1169, 760)
p.text("Permission flow — and why the order is a store requirement", 40, 18, 800, 28)
p.text("Google Play rejects background location when the disclosure is missing, late, or hidden. The library has to make "
       "the compliant order the easy order.", 40, 44, 1060, 32, SUB)

p.lane("Android — two prompts, fixed order", 40, 86, 1090, 330)
d1 = p.node("in-app PROMINENT DISCLOSURE\n"
            "• before the runtime prompt\n"
            "• during normal use, not behind settings\n"
            "• contains the word “location”\n"
            "• plus one of: “background” / “when the app is closed” /\n"
            "   “always in use” / “when the app is not in use”",
            70, 122, 340, 112, BOX + RED)
d2 = p.node("ACCESS_FINE_LOCATION /\nACCESS_COARSE_LOCATION prompt", 450, 140, 250, 60, BOX + BLUE)
d3 = p.node("granted?", 740, 142, 130, 56, DEC + WHITE)
p.edge(d1, d2); p.edge(d2, d3)

d4 = p.node("API 29+?", 740, 240, 130, 56, DEC + WHITE)
p.edge(d3, d4, "yes", E_GRN, exit_=("0.5", "1"), entry=("0.5", "0"))
d_den = p.node("resolve Denied", 920, 150, 160, 40, BOX + RED)
p.edge(d3, d_den, "no", E_RED, exit_=("1", "0.5"), entry=("0", "0.5"))

d5 = p.node("SEPARATE prompt:\nACCESS_BACKGROUND_LOCATION\n(asking for both at once silently drops it)",
            380, 236, 320, 68, BOX + ORANGE)
p.edge(d4, d5, "yes", E, exit_=("0", "0.5"), entry=("1", "0.5"))
d_wiu = p.node("resolve Always", 920, 248, 160, 40, BOX + GREEN)
p.edge(d4, d_wiu, "no — pre-29", E_DASH, exit_=("1", "0.5"), entry=("0", "0.5"))

d6 = p.node("resolve Always  (background granted)\nor WhenInUse  (foreground only)", 380, 330, 320, 52, BOX + GREEN)
p.edge(d5, d6, "", E, exit_=("0.5", "1"), entry=("0.5", "0"))

p.lane("iOS — one call, resolved immediately", 40, 436, 1090, 150)
i1 = p.node("requestAuthorization(always:)", 70, 472, 230, 50, BOX + BLUE)
i2 = p.node("resolve with the CURRENT status\n(iOS does not re-prompt once answered;\nawaiting the delegate would deadlock)",
            340, 466, 320, 62, BOX + ORANGE)
i3 = p.node("app observes the real transition\nvia the providerchange event", 700, 466, 290, 62, BOX + GREEN)
p.edge(i1, i2); p.edge(i2, i3)

p.node("WhenInUse → Always can be presented ONCE per install. requestAuthorization(always:) is deliberate about "
       "when it escalates: asking for Always before the user has context is the most common way to lose it permanently.",
       40, 600, 540, 76, NOTE + RED)
p.node("Library obligations (both currently incomplete — see docs/platform-compliance.md)\n"
       "• requestPermission() must support a disclosure step before the prompt — that is what the commercial SDK's "
       "backgroundPermissionRationale is for. Treat it as a compliance feature.\n"
       "• NOT declaring ACCESS_BACKGROUND_LOCATION must be a documented first-class path, not a hidden opt-out: Play "
       "rejects background location where a foreground service would do.",
       600, 600, 530, 110, NOTE + YELLOW)
pages.append(p)

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "expo-background-geolocation.drawio")
write(OUT, pages)
print(f"wrote {len(pages)} pages to {OUT}")
