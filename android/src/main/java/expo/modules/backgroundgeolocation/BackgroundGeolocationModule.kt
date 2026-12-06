package expo.modules.backgroundgeolocation

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * The Expo module: a thin, declarative façade over [TrackingController].
 *
 * Note how little is here compared with the equivalent TurboModule. There is no
 * codegen spec, no `ReadableMap`/`WritableMap` marshalling, no
 * `addListener`/`removeListeners` stubs, and no `#ifdef` for the new
 * architecture. `Events(...)` plus `sendEvent(...)` replaces
 * `RCTDeviceEventEmitter`, and plain `Map<String, Any?>` crosses the bridge
 * directly.
 *
 * Keep it that way: no tracking logic belongs in this file. The module can be
 * torn down and recreated at any time (a Expo reload, a configuration change),
 * while tracking must not be interrupted.
 */
class BackgroundGeolocationModule : Module() {

    override fun definition() = ModuleDefinition {
        Name("BackgroundGeolocation")

        Events(
            "location",
            "locationerror",
            "motionchange",
            "activitychange",
            "providerchange",
            "geofence",
            "geofenceschange",
            "http",
            "connectivitychange",
            "powersavechange",
            "enabledchange",
        )

        OnCreate {
            TrackingController.requireInit(context)
            // Attach the sink so native events reach JS while a React context
            // exists. Detached in OnDestroy so a dead context is never called.
            TrackingController.eventSink = { event, payload ->
                runCatching { sendEvent(event, payload) }
            }
        }

        OnDestroy {
            TrackingController.eventSink = null
        }

        // -------------------------------------------------------------------
        // Lifecycle
        // -------------------------------------------------------------------

        AsyncFunction("ready") { config: Map<String, Any?> ->
            TrackingController.requireInit(context)
            TrackingController.applyConfig(config)
            TrackingController.state()
        }

        AsyncFunction("setConfig") { config: Map<String, Any?> ->
            TrackingController.applyConfig(config)
            TrackingController.state()
        }

        AsyncFunction("reset") { config: Map<String, Any?> ->
            TrackingController.resetConfig(config)
            TrackingController.state()
        }

        AsyncFunction("getState") {
            TrackingController.state()
        }

        AsyncFunction("start") {
            TrackingController.start(trackingMode = 1)
            TrackingController.state()
        }

        AsyncFunction("stop") {
            TrackingController.stop()
            TrackingController.state()
        }

        AsyncFunction("startGeofences") {
            TrackingController.start(trackingMode = 0)
            TrackingController.state()
        }

        // -------------------------------------------------------------------
        // Motion
        // -------------------------------------------------------------------

        AsyncFunction("changePace") { isMoving: Boolean ->
            TrackingController.changePace(isMoving)
            TrackingController.state()
        }

        // -------------------------------------------------------------------
        // Geolocation
        // -------------------------------------------------------------------

        AsyncFunction("getCurrentPosition") { options: Map<String, Any?>, promise: Promise ->
            val timeout = (options["timeout"] as? Number)?.toLong() ?: 30_000L
            val persist = options["persist"] as? Boolean ?: true
            TrackingController.requestSingleFix(timeout, persist) { record ->
                if (record == null) {
                    promise.reject("E_LOCATION_TIMEOUT", "Could not acquire a location fix", null)
                } else {
                    promise.resolve(Serialization.locationToMap(record))
                }
            }
        }

        AsyncFunction("watchPosition") { _: Map<String, Any?> ->
            // TODO(watchPosition): a dedicated high-frequency request that does
            // not disturb the state machine. Until then, callers get the normal
            // `location` stream, which is the common case anyway.
            0
        }

        AsyncFunction("stopWatchPosition") { _: Int -> true }

        // -------------------------------------------------------------------
        // Odometer
        // -------------------------------------------------------------------

        AsyncFunction("getOdometer") { TrackingController.odometer() }

        AsyncFunction("setOdometer") { value: Double ->
            TrackingController.setOdometer(value.toFloat())
        }

        // -------------------------------------------------------------------
        // Geofencing
        // -------------------------------------------------------------------

        AsyncFunction("addGeofence") { geofence: Map<String, Any?> ->
            val record = geofence.toGeofenceRecord()
            TrackingController.locations.upsertGeofences(listOf(record))
            TrackingController.geofences.syncUserGeofences(listOf(record))
            true
        }

        AsyncFunction("addGeofences") { geofences: List<Map<String, Any?>> ->
            val records = geofences.map { it.toGeofenceRecord() }
            TrackingController.locations.upsertGeofences(records)
            TrackingController.geofences.syncUserGeofences(records)
            true
        }

        AsyncFunction("removeGeofence") { identifier: String ->
            TrackingController.locations.removeGeofences(listOf(identifier))
            TrackingController.geofences.removeUserGeofences(listOf(identifier))
            true
        }

        AsyncFunction("removeGeofences") { identifiers: List<String> ->
            TrackingController.locations.removeGeofences(identifiers)
            if (identifiers.isEmpty()) {
                TrackingController.geofences.removeAll()
            } else {
                TrackingController.geofences.removeUserGeofences(identifiers)
            }
            true
        }

        AsyncFunction("getGeofences") {
            TrackingController.locations.geofences().map { Serialization.geofenceToMap(it) }
        }

        AsyncFunction("getGeofence") { identifier: String ->
            TrackingController.locations.geofence(identifier)?.let {
                Serialization.geofenceToMap(it)
            }
        }

        AsyncFunction("geofenceExists") { identifier: String ->
            TrackingController.locations.geofence(identifier) != null
        }

        // -------------------------------------------------------------------
        // Persistence
        // -------------------------------------------------------------------

        AsyncFunction("getLocations") { query: Map<String, Any?> ->
            TrackingController.locations.query(
                start = (query["start"] as? Number)?.toLong(),
                end = (query["end"] as? Number)?.toLong(),
                limit = (query["limit"] as? Number)?.toInt(),
                descending = (query["order"] as? String)?.uppercase() == "DESC",
            ).map { Serialization.locationToMap(it) }
        }

        AsyncFunction("getCount") { TrackingController.locations.count() }

        AsyncFunction("insertLocation") { location: Map<String, Any?> ->
            val coords = location["coords"] as? Map<*, *> ?: emptyMap<String, Any?>()
            TrackingController.locations.insert(
                LocationRecord(
                    timestamp = (location["timestamp"] as? Number)?.toLong()
                        ?: System.currentTimeMillis(),
                    latitude = (coords["latitude"] as? Number)?.toDouble() ?: 0.0,
                    longitude = (coords["longitude"] as? Number)?.toDouble() ?: 0.0,
                    accuracy = (coords["accuracy"] as? Number)?.toFloat() ?: 0f,
                    extras = (location["extras"] as? Map<String, Any?>)
                        ?.let { Serialization.mapToJson(it).toString() },
                )
            )
        }

        AsyncFunction("destroyLocation") { uuid: String ->
            TrackingController.locations.delete(listOf(uuid)) > 0
        }

        AsyncFunction("destroyLocations") {
            TrackingController.locations.deleteAll()
            true
        }

        AsyncFunction("sync") {
            SyncWorker.enqueue(context)
            // Resolves with what is currently queued. The upload itself is
            // asynchronous — subscribe to `http` for per-request outcomes.
            TrackingController.locations.query().map { Serialization.locationToMap(it) }
        }

        // -------------------------------------------------------------------
        // Permissions & device
        // -------------------------------------------------------------------

        AsyncFunction("requestPermission") { permission: String?, promise: Promise ->
            requestPermission(permission, promise)
        }

        AsyncFunction("requestTemporaryFullAccuracy") { _: String ->
            // iOS-only concept. Android has no per-request accuracy escalation.
            0
        }

        AsyncFunction("getProviderState") { TrackingController.providerState() }

        AsyncFunction("isPowerSaveMode") {
            val pm = context.getSystemService(android.content.Context.POWER_SERVICE)
                as? android.os.PowerManager
            pm?.isPowerSaveMode ?: false
        }

        AsyncFunction("isIgnoringBatteryOptimizations") {
            val pm = context.getSystemService(android.content.Context.POWER_SERVICE)
                as? android.os.PowerManager
            pm?.isIgnoringBatteryOptimizations(context.packageName) ?: true
        }

        AsyncFunction("openSettings") { target: String ->
            val intent = when (target) {
                "location" -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                "batteryOptimization" ->
                    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                else -> Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", context.packageName, null)
                )
            }.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            runCatching { context.startActivity(intent) }.isSuccess
        }

        AsyncFunction("finishHeadlessTask") { taskId: Int ->
            HeadlessDispatcher.finishTask(taskId)
        }
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    private val context
        get() = requireNotNull(appContext.reactContext) {
            "React context is unavailable"
        }

    /**
     * Android 10+ requires background location in a *separate* prompt, after
     * foreground permission has been granted; asking for both at once gets the
     * background one silently dropped. So: foreground first, then background,
     * and report the combined result.
     */
    private fun requestPermission(permission: String?, promise: Promise) {
        val permissions = appContext.permissions
            ?: return promise.reject("E_NO_PERMISSIONS", "Permissions module unavailable", null)

        // expo-modules-core's askForPermissionsWithPermissionsManager *resolves the
        // Promise it is handed* with the prompt result — it is not a callback API.
        // Adapt a continuation to that: onPrompted runs once the prompt returns (we
        // re-read the real grant state via LocationEngine rather than parse the
        // result bundle), and any rejection is forwarded to the caller's promise.
        fun resolveAfter(onPrompted: () -> Unit): Promise = object : Promise {
            override fun resolve(value: Any?) = onPrompted()
            override fun reject(code: String?, message: String?, cause: Throwable?) =
                promise.reject(code ?: "E_PERMISSION", message, cause)
        }

        if (permission == "motion") {
            if (Build.VERSION.SDK_INT < 29) return promise.resolve(STATUS_ALWAYS)
            Permissions.askForPermissionsWithPermissionsManager(
                permissions,
                resolveAfter { promise.resolve(STATUS_ALWAYS) },
                Manifest.permission.ACTIVITY_RECOGNITION,
            )
            return
        }

        // Foreground location first; on Android 10+ background is a separate prompt.
        Permissions.askForPermissionsWithPermissionsManager(
            permissions,
            resolveAfter {
                val engine = LocationEngine(context)
                when {
                    !engine.hasForegroundPermission -> promise.resolve(STATUS_DENIED)
                    Build.VERSION.SDK_INT < 29 || engine.hasBackgroundPermission ->
                        promise.resolve(STATUS_ALWAYS)
                    // Second prompt: background location.
                    else -> Permissions.askForPermissionsWithPermissionsManager(
                        permissions,
                        resolveAfter {
                            promise.resolve(
                                if (LocationEngine(context).hasBackgroundPermission) STATUS_ALWAYS
                                else STATUS_WHEN_IN_USE
                            )
                        },
                        Manifest.permission.ACCESS_BACKGROUND_LOCATION,
                    )
                }
            },
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
    }

    private fun Map<String, Any?>.toGeofenceRecord() = GeofenceRecord(
        identifier = this["identifier"] as? String
            ?: throw IllegalArgumentException("geofence.identifier is required"),
        latitude = (this["latitude"] as? Number)?.toDouble()
            ?: throw IllegalArgumentException("geofence.latitude is required"),
        longitude = (this["longitude"] as? Number)?.toDouble()
            ?: throw IllegalArgumentException("geofence.longitude is required"),
        radius = (this["radius"] as? Number)?.toFloat()
            ?: throw IllegalArgumentException("geofence.radius is required"),
        notifyOnEntry = this["notifyOnEntry"] as? Boolean ?: true,
        notifyOnExit = this["notifyOnExit"] as? Boolean ?: true,
        notifyOnDwell = this["notifyOnDwell"] as? Boolean ?: false,
        loiteringDelay = (this["loiteringDelay"] as? Number)?.toInt() ?: 0,
        extras = (this["extras"] as? Map<String, Any?>)
            ?.let { Serialization.mapToJson(it).toString() },
    )

    private companion object {
        const val STATUS_DENIED = 2
        const val STATUS_ALWAYS = 3
        const val STATUS_WHEN_IN_USE = 4
    }
}
