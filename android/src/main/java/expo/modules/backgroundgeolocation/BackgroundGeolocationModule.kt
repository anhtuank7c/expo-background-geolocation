package expo.modules.backgroundgeolocation

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.Process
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
        // Simulation (testing aid)
        // -------------------------------------------------------------------

        AsyncFunction("startSimulation") { params: Map<String, Any?> ->
            @Suppress("UNCHECKED_CAST")
            val routePoints = (params["route"] as? List<Map<String, Any?>>).orEmpty()
            val route = routePoints.map {
                SimulatedTrack.Point(
                    latitude = (it["latitude"] as? Number)?.toDouble() ?: 0.0,
                    longitude = (it["longitude"] as? Number)?.toDouble() ?: 0.0,
                )
            }
            // Only honour recorded time when every point carries a timestamp.
            val times = routePoints.map { (it["timestamp"] as? Number)?.toLong() }
            val haveAllTimes = times.isNotEmpty() && times.all { it != null }
            TrackingController.startSimulation(
                RouteSimulator.Spec(
                    points = route,
                    speedMps = (params["speed"] as? Number)?.toDouble() ?: 8.0,
                    intervalMs = (params["interval"] as? Number)?.toLong() ?: 1000L,
                    loop = params["loop"] as? Boolean ?: false,
                    accuracy = (params["accuracy"] as? Number)?.toFloat() ?: 5f,
                    times = if (haveAllTimes) times.filterNotNull() else null,
                    useRecordedTime = params["useRecordedTime"] as? Boolean ?: false,
                    timeScale = (params["timeScale"] as? Number)?.toDouble() ?: 1.0,
                )
            )
            TrackingController.state()
        }

        AsyncFunction("stopSimulation") {
            TrackingController.stopSimulation()
            TrackingController.state()
        }

        // -------------------------------------------------------------------
        // Geolocation
        // -------------------------------------------------------------------

        AsyncFunction("getCurrentPosition") { options: Map<String, Any?>, promise: Promise ->
            val timeout = (options["timeout"] as? Number)?.toLong()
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
            TrackingController.addGeofences(listOf(geofence.toGeofenceRecord()))
            true
        }

        AsyncFunction("addGeofences") { geofences: List<Map<String, Any?>> ->
            TrackingController.addGeofences(geofences.map { it.toGeofenceRecord() })
            true
        }

        AsyncFunction("removeGeofence") { identifier: String ->
            TrackingController.removeGeofences(listOf(identifier))
            true
        }

        AsyncFunction("removeGeofences") { identifiers: List<String> ->
            TrackingController.removeGeofences(identifiers)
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

        AsyncFunction("getSensors") {
            val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
            fun has(type: Int) = sm?.getDefaultSensor(type) != null
            mapOf(
                "platform" to "android",
                "accelerometer" to has(Sensor.TYPE_ACCELEROMETER),
                "gyroscope" to has(Sensor.TYPE_GYROSCOPE),
                "magnetometer" to has(Sensor.TYPE_MAGNETIC_FIELD),
                "significantMotion" to has(Sensor.TYPE_SIGNIFICANT_MOTION),
            )
        }

        AsyncFunction("isPowerSaveMode") {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            pm?.isPowerSaveMode ?: false
        }

        AsyncFunction("isIgnoringBatteryOptimizations") { isIgnoringBatteryOptimizations() }

        AsyncFunction("isAutoStartEnabled") { autoStartState() }

        AsyncFunction("requestIgnoreBatteryOptimizations") {
            requestIgnoreBatteryOptimizations()
        }

        AsyncFunction("openSettings") { target: String ->
            when (target) {
                "autostart" -> launchFirst(autostartIntents() + appDetailsIntent())
                "location" -> launchFirst(listOf(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)))
                "batteryOptimization" ->
                    launchFirst(listOf(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)))
                else -> launchFirst(listOf(appDetailsIntent()))
            }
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

    // -----------------------------------------------------------------------
    // Battery optimization / OEM auto-start
    // -----------------------------------------------------------------------

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        return pm?.isIgnoringBatteryOptimizations(context.packageName) ?: true
    }

    /**
     * Read the OEM "auto-start" switch state as "enabled" / "disabled" / "unknown".
     *
     * This is the half of the wake-up fix that battery-optimization exemption does
     * not cover, and unlike the exemption there is no public API to read it. Only
     * MIUI exposes it, through a vendor-custom app-op (code 10008) that the hidden
     * int-overload of AppOpsManager.checkOpNoThrow will resolve to a mode:
     * MODE_ALLOWED when auto-start is on, MODE_IGNORED when off.
     *
     * Everything about that is fragile — the op code is undocumented, the method is
     * hidden, and both can change between ROM versions — so the whole thing is a
     * best-effort probe: gate on MIUI, reflect, and on *any* failure or an
     * unexpected mode return "unknown" rather than a guess. A caller must never
     * read "unknown" as "off"; it means the state is genuinely unreadable here.
     * See TODO(oem-wake) and docs/integration.md §7 (dontkillmyapp.com).
     */
    private fun autoStartState(): String {
        // ro.miui.ui.version.name is the definitive MIUI marker; the manufacturer
        // check is a cheap pre-filter for the common Xiaomi family brands.
        if (Build.MANUFACTURER.lowercase() !in setOf("xiaomi", "redmi", "poco")) {
            return "unknown"
        }
        return try {
            val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val checkOp = AppOpsManager::class.java.getMethod(
                "checkOpNoThrow",
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType,
                String::class.java,
            )
            val mode = checkOp.invoke(
                ops,
                MIUI_OP_AUTO_START,
                Process.myUid(),
                context.packageName,
            ) as Int
            when (mode) {
                AppOpsManager.MODE_ALLOWED -> "enabled"
                AppOpsManager.MODE_IGNORED -> "disabled"
                // MODE_DEFAULT / MODE_ERRORED or anything else: don't pretend to know.
                else -> "unknown"
            }
        } catch (t: Throwable) {
            "unknown"
        }
    }

    /**
     * The exemption flow. On Doze-aggressive OEMs the stationary wake-up path
     * (geofence exit / activity-transition broadcasts) is not delivered to an app
     * the OS has idled, so a real deployment needs this.
     *
     * If the app already holds the exemption we are done. Otherwise we prefer the
     * one-tap system dialog (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS), which
     * requires the REQUEST_IGNORE_BATTERY_OPTIMIZATIONS permission — Play-sensitive,
     * so the config plugin only declares it on opt-in. Without it we fall back to
     * the battery-optimization settings list, which needs no permission. The dialog
     * is asynchronous and we cannot observe the user's choice here, so we return the
     * current (pre-prompt) state: a `false` tells the caller to re-check with
     * isIgnoringBatteryOptimizations once the user returns.
     */
    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimizations(): Boolean {
        if (isIgnoringBatteryOptimizations()) return true
        val canPromptDirectly = context.checkSelfPermission(
            Manifest.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS
        ) == PackageManager.PERMISSION_GRANTED
        val intents = buildList {
            if (canPromptDirectly) {
                add(
                    Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:${context.packageName}"),
                    )
                )
            }
            add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
        launchFirst(intents)
        return false
    }

    private fun appDetailsIntent(): Intent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.fromParts("package", context.packageName, null),
    )

    /** Launch the first intent that resolves; returns whether one was launched. */
    private fun launchFirst(intents: List<Intent>): Boolean {
        for (intent in intents) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(context.packageManager) == null) continue
            if (runCatching { context.startActivity(intent) }.isSuccess) return true
        }
        return false
    }

    /**
     * Best-effort OEM auto-start / background-launch manager screens. These
     * component names are undocumented and drift between ROM versions, so each is
     * tried in turn and the first that resolves wins; [launchFirst] falls through
     * to the app-details page when none do. This is the other half of the wake-up
     * fix on Xiaomi and peers: battery-optimization exemption alone does not undo
     * their separate "auto-start" block.
     *
     * Component names here are undocumented and drift between ROM versions. When a
     * device isn't covered (or the component moved), point the user instead at the
     * per-vendor guide at https://dontkillmyapp.com/<manufacturer> — the
     * community-maintained catalog of these OEM steps. See docs/integration.md §7.
     */
    private fun autostartIntents(): List<Intent> {
        fun cmp(pkg: String, cls: String) = Intent().setClassName(pkg, cls)
        return when (Build.MANUFACTURER.lowercase()) {
            "xiaomi", "redmi", "poco" -> listOf(
                cmp(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.autostart.AutoStartManagementActivity",
                ),
            )
            "oppo", "realme" -> listOf(
                cmp(
                    "com.coloros.safecenter",
                    "com.coloros.safecenter.permission.startup.StartupAppListActivity",
                ),
                cmp(
                    "com.coloros.safecenter",
                    "com.coloros.safecenter.startupapp.StartupAppListActivity",
                ),
                cmp("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
            )
            "vivo", "iqoo" -> listOf(
                cmp(
                    "com.vivo.permissionmanager",
                    "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
                ),
                cmp("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"),
            )
            "huawei", "honor" -> listOf(
                cmp(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
                ),
                cmp(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.optimize.process.ProtectActivity",
                ),
            )
            "letv" -> listOf(
                cmp("com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"),
            )
            "asus" -> listOf(
                cmp("com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"),
            )
            else -> emptyList()
        }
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
                    // Second prompt: background location. A Play-required
                    // prominent disclosure is shown first when configured.
                    else -> {
                        val promptBackground = {
                            Permissions.askForPermissionsWithPermissionsManager(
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
                        val config = TrackingController.currentConfig()
                        if (config.hasBackgroundRationale()) {
                            showBackgroundRationale(
                                config,
                                onProceed = promptBackground,
                                onDecline = { promise.resolve(STATUS_WHEN_IN_USE) },
                            )
                        } else {
                            promptBackground()
                        }
                    }
                }
            },
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
    }

    /**
     * Show the prominent background-location disclosure before the OS prompt
     * (Google Play requirement). Tokens `{applicationName}` /
     * `{backgroundPermissionOptionLabel}` are substituted; a warning is logged if
     * the message does not meet Play's wording rules (it won't block, but it will
     * get the app rejected). With no Activity to host the dialog we cannot show
     * UI, so we proceed straight to the prompt rather than silently stall.
     */
    private fun showBackgroundRationale(
        config: Config,
        onProceed: () -> Unit,
        onDecline: () -> Unit,
    ) {
        val activity = appContext.currentActivity
        if (activity == null) {
            onProceed()
            return
        }
        val pm = context.packageManager
        val appName = pm.getApplicationLabel(context.applicationInfo).toString()
        val optionLabel = if (Build.VERSION.SDK_INT >= 30) {
            pm.backgroundPermissionOptionLabel.toString()
        } else {
            "Allow all the time"
        }
        fun sub(text: String) = Disclosure.substitute(text, appName, optionLabel)

        val message = sub(config.backgroundPermissionRationaleMessage)
        if (!Disclosure.isPlayCompliant(config.backgroundPermissionRationaleMessage)) {
            android.util.Log.w(
                "ExpoBgGeo",
                "backgroundPermissionRationale.message should contain \"location\" and a " +
                    "background phrase (background / when the app is closed / always in use / " +
                    "when the app is not in use) or Google Play will reject the app.",
            )
        }

        val positive = config.backgroundPermissionRationalePositiveAction
            .ifBlank { optionLabel }
        val negative = config.backgroundPermissionRationaleNegativeAction.ifBlank { "Cancel" }

        activity.runOnUiThread {
            AlertDialog.Builder(activity)
                .setTitle(sub(config.backgroundPermissionRationaleTitle).ifBlank { null })
                .setMessage(message)
                .setCancelable(false)
                .setPositiveButton(sub(positive)) { d, _ -> d.dismiss(); onProceed() }
                .setNegativeButton(sub(negative)) { d, _ -> d.dismiss(); onDecline() }
                .show()
        }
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

        /** MIUI's vendor-custom app-op for the per-app "auto-start" switch. */
        const val MIUI_OP_AUTO_START = 10008
    }
}
