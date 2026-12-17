package expo.modules.backgroundgeolocation

import android.content.Context
import android.content.Intent
import android.location.Location as AndroidLocation
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import expo.modules.backgroundgeolocation.Config.Companion.isEnabled
import expo.modules.backgroundgeolocation.Config.Companion.monitoredGeofenceIds
import expo.modules.backgroundgeolocation.Config.Companion.motionState
import expo.modules.backgroundgeolocation.Config.Companion.odometer
import expo.modules.backgroundgeolocation.Config.Companion.trackingMode
import org.json.JSONObject

/**
 * Process-wide orchestrator.
 *
 * This is a singleton rather than state on the Expo module because it must
 * outlive the React context. The foreground service, the geofence receiver and
 * the boot receiver can all run in a process where JS has never been loaded;
 * they drive this object directly, and it only *forwards* to JS if a module
 * happens to be attached.
 *
 * Anything that must survive process death lives in SharedPreferences (config,
 * enabled flag, motion state, odometer) or SQLite (queue, geofences) — never
 * in a field here.
 */
object TrackingController : LocationEngine.Listener {

    private const val TAG = "ExpoBgGeo"

    /** Attached when a React context exists. Null in headless/boot contexts. */
    @Volatile
    var eventSink: ((String, Map<String, Any?>) -> Unit)? = null

    private lateinit var appContext: Context
    private lateinit var machine: MotionStateMachine
    private lateinit var locationEngine: LocationEngine
    private lateinit var geofenceEngine: GeofenceEngine
    private lateinit var store: LocationStore

    private var config: Config = Config()
    private var initialized = false

    /** Last fix seen, so an activitychange audit row can be anchored while stationary. */
    private var lastLocation: AndroidLocation? = null

    /**
     * Last activity type surfaced to JS / the audit queue, for de-duplication.
     * The iOS twin's `CMMotionActivityManager` flaps between `unknown` and
     * `still` every few seconds; without this guard every delivery became an
     * emitted event and a SQLite row. Kept in step with iOS even though
     * Android's `ActivityTransition` API is already transition-based, so the
     * de-dup semantics are identical across platforms. Transient on purpose: a
     * fresh process re-records the first observed activity.
     */
    private var lastEmittedActivity = "unknown"

    /** A paging round ran before any fix was available; re-page on the next one. */
    private var pendingGeofenceRepage = false

    private val handler = Handler(Looper.getMainLooper())
    private val ticker = object : Runnable {
        override fun run() {
            if (!initialized) return
            apply(machine.onTick())
            handler.postDelayed(this, TICK_INTERVAL_MS)
        }
    }

    // -----------------------------------------------------------------------
    // Setup
    // -----------------------------------------------------------------------

    @Synchronized
    fun initialize(context: Context) {
        if (initialized) return
        appContext = context.applicationContext
        config = Config.load(appContext)
        store = LocationStore.get(appContext)
        // Any batch left in-flight by a crash during upload is ours again.
        store.releaseAll()
        locationEngine = LocationEngine(appContext).also { it.listener = this }
        geofenceEngine = GeofenceEngine(appContext)
        machine = MotionStateMachine(config)
        machine.restore(
            state = when (appContext.motionState) {
                "moving" -> MotionStateMachine.State.MOVING
                "stationary" -> MotionStateMachine.State.STATIONARY
                else -> MotionStateMachine.State.STOPPED
            },
            odometer = appContext.odometer,
        )
        initialized = true
        log("initialized; restored state=${machine.state} odometer=${machine.odometer}")
    }

    fun requireInit(context: Context) {
        if (!initialized) initialize(context)
    }

    // -----------------------------------------------------------------------
    // Public control surface (called from the Expo module and from receivers)
    // -----------------------------------------------------------------------

    fun applyConfig(patch: Map<String, Any?>): Config {
        config = if (patch["reset"] == true) {
            Config.merge(Config(), patch - "reset")
        } else {
            Config.merge(config, patch)
        }
        Config.save(appContext, config)
        machine.updateConfig(config)
        return config
    }

    fun resetConfig(patch: Map<String, Any?>): Config {
        Config.clear(appContext)
        config = Config.merge(Config(), patch)
        Config.save(appContext, config)
        machine.updateConfig(config)
        return config
    }

    fun currentConfig(): Config = config

    fun start(trackingMode: Int = 1) {
        appContext.isEnabled = true
        appContext.trackingMode = trackingMode

        if (trackingMode == 1) {
            if (!locationEngine.hasForegroundPermission) {
                emit("locationerror", mapOf("code" to 1, "message" to "Location permission denied"))
                return
            }
            TrackingService.start(appContext)
            apply(machine.start())
            locationEngine.startActivityUpdates(config)
            handler.removeCallbacks(ticker)
            handler.postDelayed(ticker, TICK_INTERVAL_MS)
        }

        repageGeofences()
        emit("enabledchange", mapOf("enabled" to true))
    }

    /**
     * Re-arm an already-enabled session after a process relaunch: a reboot
     * (BootReceiver) or a START_STICKY service restart. [initialize] only
     * rebuilds in-memory state; this re-establishes the location engine and/or
     * the stationary geofence for the restored motion state, which is what
     * actually keeps tracking alive after an OS kill. Without it, [start] is a
     * no-op on relaunch (the machine is no longer STOPPED), so the hardware
     * stays dark and tracking silently dies.
     *
     * No-op unless a session is enabled and active (machine not STOPPED) in
     * location mode with permission. Callers must have run [requireInit] first.
     * Invariant #4: runs with no JS attached — reads prefs + SQLite only.
     */
    fun resume() {
        if (!appContext.isEnabled) return
        if (appContext.trackingMode != 1) {
            // Platform/geofence-only mode: just reconcile the OS geofences.
            repageGeofences()
            return
        }
        if (machine.state == MotionStateMachine.State.STOPPED) return
        if (!locationEngine.hasForegroundPermission) {
            emit("locationerror", mapOf("code" to 1, "message" to "Location permission denied"))
            return
        }
        TrackingService.start(appContext)
        // The stationary geofence is centred on where the device parked; the
        // machine does not persist that across a relaunch, so recover the anchor
        // from the newest persisted fix. Null (empty queue) leaves it unarmed.
        val anchor = store.query(limit = 1, descending = true).firstOrNull()?.let {
            MotionStateMachine.Fix(
                timestamp = it.timestamp,
                latitude = it.latitude,
                longitude = it.longitude,
                accuracy = it.accuracy,
                speed = it.speed,
                altitude = it.altitude,
                heading = it.heading,
            )
        }
        apply(machine.resume(anchor))
        locationEngine.startActivityUpdates(config)
        handler.removeCallbacks(ticker)
        handler.postDelayed(ticker, TICK_INTERVAL_MS)
        repageGeofences()
    }

    // --- Geofences (public API + paging) -----------------------------------

    fun addGeofences(records: List<GeofenceRecord>) {
        store.upsertGeofences(records)
        repageGeofences()
    }

    fun removeGeofences(identifiers: List<String>) {
        val targets = identifiers.ifEmpty { store.geofences().map { it.identifier } }
        store.removeGeofences(targets)
        repageGeofences()
    }

    /**
     * Re-run the pager and reconcile what the OS monitors ("infinite
     * geofencing"). Safe to call with no JS (invariant #4): reads SQLite + prefs
     * + lastLocation, all native. Android reconciles *incrementally* — only
     * newly-nearest fences are (re)added — because GeofencingClient re-fires the
     * initial-enter trigger for any fence re-registered, which would spam ENTER
     * on every re-page.
     *
     * TODO(paging-verify): the decision layer (GeofencePager) is unit-tested and
     * this wiring compiles, but the end-to-end re-page/wake has NOT been run on a
     * device — load ~500 fences, walk out of the proximity fence, confirm
     * geofenceschange + ENTER/EXIT on the new set. Shares the OEM broadcast-
     * suppression / region-latency risk of the rest of the geofence path.
     */
    fun repageGeofences() {
        // Geofence monitoring follows the tracking session: while stopped,
        // monitor nothing. Otherwise a background relaunch, a config change or
        // an addGeofence while stopped would re-arm GeofencingClient and keep
        // location active after stop(). The persisted registry is untouched;
        // start() re-pages from it. Resetting the monitored set here also
        // guarantees start()'s pager sees an empty prior set and actually
        // re-adds every fence.
        if (!appContext.isEnabled) {
            val prev = appContext.monitoredGeofenceIds
            if (prev.isNotEmpty()) {
                geofenceEngine.removeUserGeofences(prev.toList() + GeofenceEngine.PROXIMITY_ID)
            }
            appContext.monitoredGeofenceIds = emptySet()
            pendingGeofenceRepage = false
            return
        }
        val all = store.geofences()
        val prev = appContext.monitoredGeofenceIds
        val cap = GeofenceEngine.MAX_OS_GEOFENCES - 2 // reserve stationary + proximity

        if (all.isEmpty()) {
            geofenceEngine.removeUserGeofences(prev.toList() + GeofenceEngine.PROXIMITY_ID)
            appContext.monitoredGeofenceIds = emptySet()
            pendingGeofenceRepage = false
            if (prev.isNotEmpty()) emitGeofencesChange(emptyList(), prev.toList())
            return
        }

        val loc = lastLocation
        val plan = if (loc != null) {
            pendingGeofenceRepage = false
            GeofencePager.plan(all, loc.latitude, loc.longitude, cap, prev)
        } else {
            // Cannot rank without a fix: monitor a prefix now, re-page on the next
            // location (only matters when actually over the cap).
            pendingGeofenceRepage = all.size > cap + 1
            GeofencePager.planWithoutLocation(all, cap, prev)
        }

        val toRemove = plan.turnedOff.toMutableList()
        if (plan.proximity == null) toRemove += GeofenceEngine.PROXIMITY_ID
        if (toRemove.isNotEmpty()) geofenceEngine.removeUserGeofences(toRemove)

        // Add only the newly-monitored fences; the fresh proximity fence replaces
        // the old one by id (EXIT-only, so no spurious ENTER on re-add).
        val toAdd = plan.turnedOn + listOfNotNull(plan.proximity?.let { proximityRecord(it) })
        if (toAdd.isNotEmpty()) geofenceEngine.syncUserGeofences(toAdd)

        appContext.monitoredGeofenceIds = plan.monitored.mapTo(mutableSetOf()) { it.identifier }
        if (plan.turnedOn.isNotEmpty() || plan.turnedOff.isNotEmpty()) {
            emitGeofencesChange(plan.turnedOn, plan.turnedOff)
        }
    }

    private fun proximityRecord(p: GeofencePager.Proximity) = GeofenceRecord(
        identifier = GeofenceEngine.PROXIMITY_ID,
        latitude = p.latitude,
        longitude = p.longitude,
        radius = p.radius,
        notifyOnEntry = false,
        notifyOnExit = true,
    )

    private fun emitGeofencesChange(on: List<GeofenceRecord>, off: List<String>) {
        emit(
            "geofenceschange",
            mapOf(
                "on" to on.map { Serialization.geofenceToMap(it) },
                "off" to off,
            ),
        )
    }

    fun stop() {
        appContext.isEnabled = false
        apply(machine.stop())
        locationEngine.stopActivityUpdates()
        // Geofencing follows the session: tear down OS monitoring on stop. The
        // registry survives; start() re-pages it.
        geofenceEngine.removeAll()
        appContext.monitoredGeofenceIds = emptySet()
        handler.removeCallbacks(ticker)
        TrackingService.stop(appContext)
        persistState()
        emit("enabledchange", mapOf("enabled" to false))
    }

    fun changePace(isMoving: Boolean) = apply(machine.changePace(isMoving))

    // --- Simulation (testing aid) ------------------------------------------

    /**
     * Replay [spec] as synthetic fixes through the normal pipeline. Arms the
     * route as the location source, starts the session (so the foreground service
     * and motion machine run as usual) and forces MOVING so fixes are recorded.
     * Needs location permission, like real tracking. See RouteSimulator.
     */
    fun startSimulation(spec: RouteSimulator.Spec) {
        locationEngine.armSimulation(spec)
        if (!appContext.isEnabled || machine.state == MotionStateMachine.State.STOPPED) {
            start(trackingMode = 1)
        } else {
            apply(machine.changePace(true))
        }
        // Guarantee the replay is running even when the machine was already MOVING
        // (changePace is then a no-op and emits no StartLocationUpdates). Idempotent
        // because the simulator start guards against a double start.
        locationEngine.startUpdates(
            config, machine.effectiveDistanceFilter(null), config.locationIntervalMs
        )
    }

    /** Stop a running route replay and end the tracking session. */
    fun stopSimulation() {
        locationEngine.disarmSimulation()
        stop()
    }

    fun onStationaryExit() {
        apply(machine.onStationaryExit(null))
        // The service may not be running if the process was just started by the
        // geofence broadcast. See TrackingService.start for the Android 12+
        // background-start caveat.
        if (appContext.isEnabled) TrackingService.start(appContext)
    }

    fun onUserGeofence(identifier: String, transition: String, location: AndroidLocation?) {
        // The proximity fence is internal: leaving it is the re-page trigger, not
        // a user geofence event. Runs with no JS (invariant #4) — repage reads
        // SQLite + prefs + the triggering fix, all native.
        if (identifier == GeofenceEngine.PROXIMITY_ID) {
            if (location != null) lastLocation = location
            repageGeofences()
            return
        }
        val record = store.geofence(identifier) ?: return
        val fix = location?.toRecord(isMoving = machine.state == MotionStateMachine.State.MOVING)
            ?.copy(geofenceIdentifier = identifier, geofenceAction = transition, event = "geofence")
        if (fix != null) {
            persist(fix)
            maybeSync()
        }
        emit(
            "geofence",
            mapOf(
                "identifier" to identifier,
                "action" to transition,
                "location" to fix?.let { Serialization.locationToMap(it) },
                "extras" to Serialization.jsonToMap(record.extras?.let { JSONObject(it) }),
            )
        )
    }

    fun state(): Map<String, Any?> = buildMap {
        putAll(Serialization.jsonToMap(config.toJson()))
        put("enabled", appContext.isEnabled)
        put("trackingMode", appContext.trackingMode)
        put("motionState", machine.state.name.lowercase())
        put("odometer", machine.odometer)
        put("pendingCount", store.count())
    }

    fun odometer(): Float = machine.odometer

    fun setOdometer(value: Float): Float {
        machine.setOdometer(value)
        appContext.odometer = value
        return value
    }

    val locations get() = store
    val geofences get() = geofenceEngine

    fun requestSingleFix(timeoutMs: Long?, persist: Boolean, onResult: (LocationRecord?) -> Unit) {
        // Default the timeout from config.locationTimeout when the call omits one,
        // so the fallback lives here and not in the façade (invariant #1).
        val effective = timeoutMs ?: config.locationTimeout
        locationEngine.requestSingleFix(config, effective) { location ->
            val record = location?.toRecord(isMoving = false)?.copy(isSample = !persist)
            if (record != null && persist) {
                store.insert(record)
                store.prune(config)
                maybeSync()
            }
            onResult(record)
        }
    }

    fun providerState(): Map<String, Any?> = mapOf(
        "enabled" to locationEngine.providersEnabled,
        "gps" to locationEngine.providersEnabled,
        "network" to locationEngine.providersEnabled,
        "status" to when {
            !locationEngine.hasForegroundPermission -> 2 // Denied
            locationEngine.hasBackgroundPermission -> 3  // Always
            else -> 4                                     // WhenInUse
        },
        // Android has no per-app accuracy toggle equivalent to iOS's reduced
        // accuracy; COARSE-only is the nearest analogue.
        "accuracyAuthorization" to if (locationEngine.hasForegroundPermission) 0 else 1,
    )

    // -----------------------------------------------------------------------
    // LocationEngine.Listener
    // -----------------------------------------------------------------------

    override fun onLocation(location: AndroidLocation) {
        // Kept so an activitychange that arrives while STATIONARY (GPS off, no
        // fresh fix) can still be persisted as an audit row anchored to the last
        // known position.
        lastLocation = location
        apply(
            machine.onLocation(
                MotionStateMachine.Fix(
                    timestamp = location.time,
                    latitude = location.latitude,
                    longitude = location.longitude,
                    accuracy = location.accuracy,
                    speed = if (location.hasSpeed()) location.speed else null,
                    altitude = if (location.hasAltitude()) location.altitude else null,
                    heading = if (location.hasBearing()) location.bearing else null,
                    // Tag fixes that came from a route replay so persisted rows and
                    // JS events are distinguishable from real GPS.
                    mock = locationEngine.isSimulating,
                )
            )
        )
        // A paging round that ran before the first fix (could not rank by
        // distance) re-pages now that we have a position.
        if (pendingGeofenceRepage) repageGeofences()
    }

    override fun onLocationError(code: Int, message: String) {
        emit("locationerror", mapOf("code" to code, "message" to message))
    }

    override fun onActivity(type: String, confidence: Int) {
        // Emit + persist only on a genuine transition. "unknown" is the
        // recognizer declining to classify, never a real activity, so it is
        // dropped outright; repeats of the same type are collapsed. This de-dup
        // is the sole guard against the iOS twin's CoreMotion every-few-seconds
        // unknown<->still flapping flooding the JS listener and the SQLite audit
        // queue. The wake decision below still sees every delivery, so detection
        // latency is unchanged.
        if (type != "unknown" && type != lastEmittedActivity) {
            lastEmittedActivity = type
            emit("activitychange", mapOf("type" to type, "confidence" to confidence))
            // Persist an audit row so the activity timeline survives without JS — in
            // particular, an activity-triggered wake leaves a trace a geofence-
            // triggered one does not. Anchored to the last known fix; skipped if we
            // have never had one.
            if (appContext.isEnabled) {
                lastLocation?.let { loc ->
                    val record = loc.toRecord(isMoving = machine.state == MotionStateMachine.State.MOVING)
                        .copy(event = "activitychange", activityType = type, activityConfidence = confidence)
                    persist(record)
                    maybeSync()
                }
            }
        }
        apply(machine.onActivityChange(type, confidence))
    }

    // -----------------------------------------------------------------------
    // Effect execution
    // -----------------------------------------------------------------------

    /**
     * Persist an auto-recorded row subject to persistMode, then prune. Returns
     * whether it was stored. Emission is unconditional at the call sites, so a
     * persistMode that drops a row still fires its JS event. Explicit API
     * inserts (getCurrentPosition, insertLocation) bypass this and always store.
     */
    private fun persist(record: LocationRecord): Boolean {
        if (!config.shouldPersist(record.event)) return false
        store.insert(record)
        store.prune(config)
        return true
    }

    private fun apply(effects: List<MotionStateMachine.Effect>) {
        for (effect in effects) {
            when (effect) {
                is MotionStateMachine.Effect.StartLocationUpdates ->
                    locationEngine.startUpdates(config, effect.distanceFilter, effect.intervalMs)

                MotionStateMachine.Effect.StopLocationUpdates ->
                    locationEngine.stopUpdates()

                is MotionStateMachine.Effect.SetStationaryGeofence ->
                    geofenceEngine.setStationaryGeofence(
                        effect.latitude, effect.longitude, effect.radius
                    )

                MotionStateMachine.Effect.ClearStationaryGeofence ->
                    geofenceEngine.clearStationaryGeofence()

                is MotionStateMachine.Effect.EmitMotionChange -> {
                    val record = effect.fix.toRecord(effect.isMoving).copy(event = "motionchange")
                    // Persist the transition itself, not just emit it: the
                    // isMoving=true row is the audit record of a wake, captured
                    // even when no JS listener is attached (invariant #5).
                    persist(record)
                    emit(
                        "motionchange",
                        mapOf(
                            "isMoving" to effect.isMoving,
                            "location" to Serialization.locationToMap(record)
                        )
                    )
                    maybeSync()
                    TrackingService.updateNotification(appContext, effect.isMoving)
                }

                is MotionStateMachine.Effect.RecordLocation -> {
                    val record = effect.fix.toRecord(effect.isMoving)
                    persist(record)
                    emit("location", Serialization.locationToMap(record))
                    maybeSync()
                }

                is MotionStateMachine.Effect.Log -> log(effect.message)

                // The machine ended its own session (stopOnStationary /
                // stopAfterElapsedMinutes). Tear down via the host stop() path;
                // it is re-entrant-safe because the machine is already STOPPED, so
                // the stop() → apply(machine.stop()) inside does nothing.
                MotionStateMachine.Effect.RequestStop -> stop()
            }
        }
        if (effects.isNotEmpty()) persistState()
    }

    private fun persistState() {
        appContext.motionState = machine.state.name.lowercase()
        appContext.odometer = machine.odometer
    }

    private fun maybeSync() {
        if (config.url == null || !config.autoSync) return
        val pending = store.count()
        if (pending >= maxOf(1, config.autoSyncThreshold)) {
            SyncWorker.enqueue(appContext)
        }
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    private fun MotionStateMachine.Fix.toRecord(isMoving: Boolean) = LocationRecord(
        timestamp = timestamp,
        latitude = latitude,
        longitude = longitude,
        accuracy = accuracy,
        altitude = altitude,
        speed = speed,
        heading = heading,
        activityType = "unknown",
        odometer = machine.odometer,
        isMoving = isMoving,
        batteryIsCharging = batteryCharging(),
        batteryLevel = batteryLevel(),
        mock = mock,
    )

    private fun AndroidLocation.toRecord(isMoving: Boolean) = LocationRecord(
        timestamp = time,
        latitude = latitude,
        longitude = longitude,
        accuracy = accuracy,
        altitude = if (hasAltitude()) altitude else null,
        speed = if (hasSpeed()) speed else null,
        heading = if (hasBearing()) bearing else null,
        odometer = machine.odometer,
        isMoving = isMoving,
        batteryIsCharging = batteryCharging(),
        batteryLevel = batteryLevel(),
    )

    private fun batteryLevel(): Float {
        val bm = appContext.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            ?: return -1f
        val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return if (pct in 0..100) pct / 100f else -1f
    }

    private fun batteryCharging(): Boolean {
        val bm = appContext.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            ?: return false
        return if (Build.VERSION.SDK_INT >= 23) bm.isCharging else false
    }

    fun emit(event: String, payload: Map<String, Any?>) {
        eventSink?.invoke(event, payload)
        if (config.enableHeadless && eventSink == null) {
            HeadlessDispatcher.dispatch(appContext, event, payload)
        }
    }

    private fun log(message: String) {
        if (config.logLevel >= 3) Log.d(TAG, message)
    }

    private const val TICK_INTERVAL_MS = 30_000L
}
