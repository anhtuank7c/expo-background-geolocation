package expo.modules.backgroundgeolocation

import android.content.Context
import org.json.JSONObject

/**
 * Tracking configuration.
 *
 * Persisted as a single JSON blob in SharedPreferences. That matters: the
 * foreground service and the geofence receivers can be started by the OS into a
 * fresh process with no React context at all, and they must be able to recover
 * the config without JS participating.
 */
data class Config(
    // Geolocation
    val desiredAccuracy: Int = -1,
    val distanceFilter: Float = 10f,
    val elasticityMultiplier: Float = 1f,
    val speedJumpFilter: Float = 300f,
    val desiredOdometerAccuracy: Float = 0f,
    val allowIdenticalLocations: Boolean = false,
    val enableTimestampMeta: Boolean = false,
    val locationAccuracyFilter: Float = 100f,
    val locationTimeout: Long = 30_000L,
    val locationUpdateInterval: Long = 0L,
    val fastestLocationUpdateInterval: Long = 0L,
    /**
     * Android only. Which location provider backs continuous updates and single
     * fixes: `"auto"` (default) uses Google Play Services' FusedLocationProvider
     * when it is available and falls back to the framework `LocationManager`
     * otherwise; `"gms"` forces Play Services (errors if absent); `"android"`
     * forces the framework provider, so tracking runs on a GMS-free device.
     * Note: activity recognition is Play-Services-only on both settings — there
     * is no framework equivalent — so `"android"` relies on the stationary
     * geofence alone to wake. No-op on iOS. See [LocationProvider].
     */
    val locationProvider: String = "auto",
    val geofenceInitialTriggerEntry: Boolean = true,
    val heartbeatInterval: Long = 0L,

    // Motion / stop detection
    val isMoving: Boolean = true,
    val motionTriggerDelay: Int = 0,
    val stationaryRadius: Float = 150f,
    val stopTimeout: Float = 5f,
    val stopDetectionDelay: Float = 0f,
    val stopSpeedThreshold: Float = 0.8f,
    val stopOnStationary: Boolean = false,
    val stopAfterElapsedMinutes: Int = 0,
    val disableStopDetection: Boolean = false,
    val disableMotionActivityUpdates: Boolean = false,
    val minimumActivityConfidence: Int = 50,
    val triggerActivities: List<String> = emptyList(),
    val activityRecognitionInterval: Long = 10_000L,

    // Persistence
    val maxDaysToPersist: Int = 3,
    val maxRecordsToPersist: Int = -1,

    // HTTP
    val url: String? = null,
    val method: String = "POST",
    val headers: Map<String, String> = emptyMap(),
    val params: Map<String, Any?> = emptyMap(),
    val extras: Map<String, Any?> = emptyMap(),
    val autoSync: Boolean = true,
    val autoSyncThreshold: Int = 0,
    val batchSync: Boolean = false,
    val maxBatchSize: Int = 100,
    val httpRootProperty: String = "location",
    val httpDropStatuses: List<Int> = listOf(401, 403, 404, 410, 422),
    val httpTimeout: Long = 0L,
    val disableAutoSyncOnCellular: Boolean = false,
    val persistMode: Int = 2,
    val locationTemplate: String = "",
    val geofenceTemplate: String = "",
    // Authorization (JWT + auto-refresh); see the Authorization decision layer.
    val authorizationStrategy: String = "",
    val authorizationAccessToken: String = "",
    val authorizationRefreshToken: String = "",
    val authorizationRefreshUrl: String = "",
    val authorizationRefreshPayload: Map<String, Any?> = emptyMap(),
    val authorizationRefreshHeaders: Map<String, String> = emptyMap(),
    val authorizationExpires: Long = -1L,

    // Lifecycle
    val stopOnTerminate: Boolean = true,
    val startOnBoot: Boolean = false,
    val enableHeadless: Boolean = false,

    // Notification
    val notificationTitle: String? = null,
    val notificationText: String = "Location tracking active",
    val notificationColor: String? = null,
    val notificationSmallIcon: String? = null,
    val notificationLargeIcon: String? = null,
    val notificationChannelName: String = "Location tracking",
    val notificationChannelId: String = "expo_background_geolocation",
    val notificationPriority: Int = 0,
    val notificationHideStopAction: Boolean = false,

    // Permissions (Android prominent-disclosure for background location)
    val backgroundPermissionRationaleTitle: String = "",
    val backgroundPermissionRationaleMessage: String = "",
    val backgroundPermissionRationalePositiveAction: String = "",
    val backgroundPermissionRationaleNegativeAction: String = "",

    // Debug
    val debug: Boolean = false,
    val logLevel: Int = 2,
) {

    /**
     * Effective location-request interval. An explicit locationUpdateInterval
     * wins; otherwise it is derived from the desired accuracy.
     */
    val locationIntervalMs: Long
        get() = if (locationUpdateInterval > 0) locationUpdateInterval else when {
            desiredAccuracy <= -2 -> 1_000L
            desiredAccuracy <= -1 -> 5_000L
            desiredAccuracy <= 10 -> 10_000L
            desiredAccuracy <= 100 -> 30_000L
            else -> 60_000L
        }

    /**
     * persistMode gate: ALL(2, default) persists everything, LOCATION(1) all but
     * geofence rows, GEOFENCE(0) only geofence rows, NONE(-1) nothing. Pure; the
     * twin of the Swift `shouldPersist`. Events still emit regardless (invariant
     * #5 is about listeners, not this config).
     */
    /**
     * Whether a prominent background-location disclosure has been configured.
     * The message is the disclosure itself, so its presence is the signal.
     */
    /**
     * The `Authorization` header value to attach to HTTP uploads, or null when no
     * access token is configured. Scheme from [authorizationStrategy].
     */
    fun authorizationHeader(): String? =
        if (authorizationAccessToken.isBlank()) {
            null
        } else {
            Authorization.headerValue(authorizationStrategy, authorizationAccessToken)
        }

    fun hasBackgroundRationale(): Boolean =
        backgroundPermissionRationaleMessage.isNotBlank() ||
            backgroundPermissionRationaleTitle.isNotBlank()

    fun shouldPersist(event: String?): Boolean = when (persistMode) {
        2 -> true
        1 -> event != "geofence"
        0 -> event == "geofence"
        else -> false
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("desiredAccuracy", desiredAccuracy)
        put("distanceFilter", distanceFilter.toDouble())
        put("elasticityMultiplier", elasticityMultiplier.toDouble())
        put("speedJumpFilter", speedJumpFilter.toDouble())
        put("desiredOdometerAccuracy", desiredOdometerAccuracy.toDouble())
        put("allowIdenticalLocations", allowIdenticalLocations)
        put("enableTimestampMeta", enableTimestampMeta)
        put("locationAccuracyFilter", locationAccuracyFilter.toDouble())
        put("locationTimeout", locationTimeout)
        put("locationUpdateInterval", locationUpdateInterval)
        put("fastestLocationUpdateInterval", fastestLocationUpdateInterval)
        put("locationProvider", locationProvider)
        put("geofenceInitialTriggerEntry", geofenceInitialTriggerEntry)
        put("heartbeatInterval", heartbeatInterval)
        put("isMoving", isMoving)
        put("motionTriggerDelay", motionTriggerDelay)
        put("stationaryRadius", stationaryRadius.toDouble())
        put("stopTimeout", stopTimeout.toDouble())
        put("stopDetectionDelay", stopDetectionDelay.toDouble())
        put("stopSpeedThreshold", stopSpeedThreshold.toDouble())
        put("stopOnStationary", stopOnStationary)
        put("stopAfterElapsedMinutes", stopAfterElapsedMinutes)
        put("disableStopDetection", disableStopDetection)
        put("disableMotionActivityUpdates", disableMotionActivityUpdates)
        put("minimumActivityConfidence", minimumActivityConfidence)
        put("triggerActivities", Serialization.listToJson(triggerActivities))
        put("activityRecognitionInterval", activityRecognitionInterval)
        put("maxDaysToPersist", maxDaysToPersist)
        put("maxRecordsToPersist", maxRecordsToPersist)
        put("url", url)
        put("method", method)
        put("headers", JSONObject(headers as Map<*, *>))
        put("params", Serialization.mapToJson(params))
        put("extras", Serialization.mapToJson(extras))
        put("autoSync", autoSync)
        put("autoSyncThreshold", autoSyncThreshold)
        put("batchSync", batchSync)
        put("maxBatchSize", maxBatchSize)
        put("httpRootProperty", httpRootProperty)
        put("httpDropStatuses", Serialization.listToJson(httpDropStatuses))
        put("httpTimeout", httpTimeout)
        put("disableAutoSyncOnCellular", disableAutoSyncOnCellular)
        put("persistMode", persistMode)
        put("locationTemplate", locationTemplate)
        put("geofenceTemplate", geofenceTemplate)
        put("authorization", JSONObject().apply {
            put("strategy", authorizationStrategy)
            put("accessToken", authorizationAccessToken)
            put("refreshToken", authorizationRefreshToken)
            put("refreshUrl", authorizationRefreshUrl)
            put("refreshPayload", Serialization.mapToJson(authorizationRefreshPayload))
            put("refreshHeaders", JSONObject(authorizationRefreshHeaders as Map<*, *>))
            put("expires", authorizationExpires)
        })
        put("stopOnTerminate", stopOnTerminate)
        put("startOnBoot", startOnBoot)
        put("enableHeadless", enableHeadless)
        put("notification", JSONObject().apply {
            put("title", notificationTitle)
            put("text", notificationText)
            put("color", notificationColor)
            put("smallIcon", notificationSmallIcon)
            put("largeIcon", notificationLargeIcon)
            put("channelName", notificationChannelName)
            put("channelId", notificationChannelId)
            put("priority", notificationPriority)
            put("hideStopAction", notificationHideStopAction)
        })
        put("backgroundPermissionRationale", JSONObject().apply {
            put("title", backgroundPermissionRationaleTitle)
            put("message", backgroundPermissionRationaleMessage)
            put("positiveAction", backgroundPermissionRationalePositiveAction)
            put("negativeAction", backgroundPermissionRationaleNegativeAction)
        })
        put("debug", debug)
        put("logLevel", logLevel)
    }

    companion object {
        private const val PREFS = "expo.backgroundgeolocation.prefs"
        private const val KEY_CONFIG = "config"
        private const val KEY_ENABLED = "enabled"
        private const val KEY_TRACKING_MODE = "trackingMode"
        private const val KEY_MOTION_STATE = "motionState"
        private const val KEY_ODOMETER = "odometer"
        private const val KEY_MONITORED_GEOFENCES = "monitoredGeofenceIds"

        fun load(context: Context): Config {
            val raw = prefs(context).getString(KEY_CONFIG, null) ?: return Config()
            return runCatching { fromJson(JSONObject(raw)) }.getOrDefault(Config())
        }

        fun save(context: Context, config: Config) {
            prefs(context).edit().putString(KEY_CONFIG, config.toJson().toString()).apply()
        }

        fun clear(context: Context) {
            prefs(context).edit().remove(KEY_CONFIG).apply()
        }

        var Context.isEnabled: Boolean
            get() = prefs(this).getBoolean(KEY_ENABLED, false)
            set(value) = prefs(this).edit().putBoolean(KEY_ENABLED, value).apply()

        var Context.trackingMode: Int
            get() = prefs(this).getInt(KEY_TRACKING_MODE, 1)
            set(value) = prefs(this).edit().putInt(KEY_TRACKING_MODE, value).apply()

        var Context.motionState: String
            get() = prefs(this).getString(KEY_MOTION_STATE, "stopped") ?: "stopped"
            set(value) = prefs(this).edit().putString(KEY_MOTION_STATE, value).apply()

        var Context.odometer: Float
            get() = prefs(this).getFloat(KEY_ODOMETER, 0f)
            set(value) = prefs(this).edit().putFloat(KEY_ODOMETER, value).apply()

        /**
         * The user-geofence identifiers the OS is currently monitoring (the paged
         * subset). Persisted so the wake path can diff on/off without JS, and a
         * re-page survives process death. A fresh set is written each page — the
         * value from getStringSet must never be mutated in place.
         */
        var Context.monitoredGeofenceIds: Set<String>
            get() = prefs(this).getStringSet(KEY_MONITORED_GEOFENCES, emptySet()) ?: emptySet()
            set(value) = prefs(this).edit().putStringSet(KEY_MONITORED_GEOFENCES, value).apply()

        private fun prefs(context: Context) =
            context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        /**
         * Build a Config from a partial JS object, falling back to [base] for
         * anything absent. This is what makes `setConfig` a merge rather than a
         * replace.
         */
        fun merge(base: Config, patch: Map<String, Any?>): Config {
            val json = base.toJson()
            // Shallow-merge, except `notification`, which JS also sends nested.
            // Keys JS also sends as nested objects: shallow-merge them so a
            // partial patch does not drop the other sub-keys.
            val nestedKeys = setOf("notification", "backgroundPermissionRationale", "authorization")
            for ((key, value) in patch) {
                if (key in nestedKeys && value is Map<*, *>) {
                    val existing = json.optJSONObject(key) ?: JSONObject()
                    for ((nk, nv) in value) existing.put(nk.toString(), nv ?: JSONObject.NULL)
                    json.put(key, existing)
                } else {
                    json.put(key, Serialization.toJsonValue(value))
                }
            }
            return fromJson(json)
        }

        fun fromJson(json: JSONObject): Config {
            val d = Config()
            val notification = json.optJSONObject("notification") ?: JSONObject()
            val rationale = json.optJSONObject("backgroundPermissionRationale") ?: JSONObject()
            val auth = json.optJSONObject("authorization") ?: JSONObject()
            return Config(
                desiredAccuracy = json.optInt("desiredAccuracy", d.desiredAccuracy),
                distanceFilter = json.optDouble("distanceFilter", d.distanceFilter.toDouble()).toFloat(),
                elasticityMultiplier = json.optDouble("elasticityMultiplier", d.elasticityMultiplier.toDouble()).toFloat(),
                speedJumpFilter = json.optDouble("speedJumpFilter", d.speedJumpFilter.toDouble()).toFloat(),
                desiredOdometerAccuracy = json.optDouble("desiredOdometerAccuracy", d.desiredOdometerAccuracy.toDouble()).toFloat(),
                allowIdenticalLocations = json.optBoolean("allowIdenticalLocations", d.allowIdenticalLocations),
                enableTimestampMeta = json.optBoolean("enableTimestampMeta", d.enableTimestampMeta),
                locationAccuracyFilter = json.optDouble("locationAccuracyFilter", d.locationAccuracyFilter.toDouble()).toFloat(),
                locationTimeout = json.optLong("locationTimeout", d.locationTimeout),
                locationUpdateInterval = json.optLong("locationUpdateInterval", d.locationUpdateInterval),
                fastestLocationUpdateInterval = json.optLong("fastestLocationUpdateInterval", d.fastestLocationUpdateInterval),
                locationProvider = json.optString("locationProvider", d.locationProvider),
                geofenceInitialTriggerEntry = json.optBoolean("geofenceInitialTriggerEntry", d.geofenceInitialTriggerEntry),
                heartbeatInterval = json.optLong("heartbeatInterval", d.heartbeatInterval),
                isMoving = json.optBoolean("isMoving", d.isMoving),
                motionTriggerDelay = json.optInt("motionTriggerDelay", d.motionTriggerDelay),
                stationaryRadius = json.optDouble("stationaryRadius", d.stationaryRadius.toDouble()).toFloat(),
                stopTimeout = json.optDouble("stopTimeout", d.stopTimeout.toDouble()).toFloat(),
                stopDetectionDelay = json.optDouble("stopDetectionDelay", d.stopDetectionDelay.toDouble()).toFloat(),
                stopSpeedThreshold = json.optDouble("stopSpeedThreshold", d.stopSpeedThreshold.toDouble()).toFloat(),
                stopOnStationary = json.optBoolean("stopOnStationary", d.stopOnStationary),
                stopAfterElapsedMinutes = json.optInt("stopAfterElapsedMinutes", d.stopAfterElapsedMinutes),
                disableStopDetection = json.optBoolean("disableStopDetection", d.disableStopDetection),
                disableMotionActivityUpdates = json.optBoolean("disableMotionActivityUpdates", d.disableMotionActivityUpdates),
                minimumActivityConfidence = json.optInt("minimumActivityConfidence", d.minimumActivityConfidence),
                triggerActivities = Serialization.jsonToList(json.optJSONArray("triggerActivities"))
                    .mapNotNull { it as? String }.ifEmpty { d.triggerActivities },
                activityRecognitionInterval = json.optLong("activityRecognitionInterval", d.activityRecognitionInterval),
                maxDaysToPersist = json.optInt("maxDaysToPersist", d.maxDaysToPersist),
                maxRecordsToPersist = json.optInt("maxRecordsToPersist", d.maxRecordsToPersist),
                url = json.optStringOrNull("url"),
                method = json.optString("method", d.method),
                headers = Serialization.jsonToStringMap(json.optJSONObject("headers")),
                params = Serialization.jsonToMap(json.optJSONObject("params")),
                extras = Serialization.jsonToMap(json.optJSONObject("extras")),
                autoSync = json.optBoolean("autoSync", d.autoSync),
                autoSyncThreshold = json.optInt("autoSyncThreshold", d.autoSyncThreshold),
                batchSync = json.optBoolean("batchSync", d.batchSync),
                maxBatchSize = json.optInt("maxBatchSize", d.maxBatchSize),
                httpRootProperty = json.optString("httpRootProperty", d.httpRootProperty),
                httpDropStatuses = Serialization.jsonToIntList(json.optJSONArray("httpDropStatuses"))
                    .ifEmpty { d.httpDropStatuses },
                httpTimeout = json.optLong("httpTimeout", d.httpTimeout),
                disableAutoSyncOnCellular = json.optBoolean("disableAutoSyncOnCellular", d.disableAutoSyncOnCellular),
                persistMode = json.optInt("persistMode", d.persistMode),
                locationTemplate = json.optString("locationTemplate", d.locationTemplate),
                geofenceTemplate = json.optString("geofenceTemplate", d.geofenceTemplate),
                authorizationStrategy = auth.optString("strategy", d.authorizationStrategy),
                authorizationAccessToken = auth.optString("accessToken", d.authorizationAccessToken),
                authorizationRefreshToken = auth.optString("refreshToken", d.authorizationRefreshToken),
                authorizationRefreshUrl = auth.optString("refreshUrl", d.authorizationRefreshUrl),
                authorizationRefreshPayload = Serialization.jsonToMap(auth.optJSONObject("refreshPayload")),
                authorizationRefreshHeaders = Serialization.jsonToStringMap(auth.optJSONObject("refreshHeaders")),
                authorizationExpires = auth.optLong("expires", d.authorizationExpires),
                stopOnTerminate = json.optBoolean("stopOnTerminate", d.stopOnTerminate),
                startOnBoot = json.optBoolean("startOnBoot", d.startOnBoot),
                enableHeadless = json.optBoolean("enableHeadless", d.enableHeadless),
                notificationTitle = notification.optStringOrNull("title"),
                notificationText = notification.optString("text", d.notificationText),
                notificationColor = notification.optStringOrNull("color"),
                notificationSmallIcon = notification.optStringOrNull("smallIcon"),
                notificationLargeIcon = notification.optStringOrNull("largeIcon"),
                notificationChannelName = notification.optString("channelName", d.notificationChannelName),
                notificationChannelId = notification.optString("channelId", d.notificationChannelId),
                notificationPriority = notification.optInt("priority", d.notificationPriority),
                notificationHideStopAction = notification.optBoolean("hideStopAction", d.notificationHideStopAction),
                backgroundPermissionRationaleTitle = rationale.optString("title", d.backgroundPermissionRationaleTitle),
                backgroundPermissionRationaleMessage = rationale.optString("message", d.backgroundPermissionRationaleMessage),
                backgroundPermissionRationalePositiveAction = rationale.optString("positiveAction", d.backgroundPermissionRationalePositiveAction),
                backgroundPermissionRationaleNegativeAction = rationale.optString("negativeAction", d.backgroundPermissionRationaleNegativeAction),
                debug = json.optBoolean("debug", d.debug),
                logLevel = json.optInt("logLevel", d.logLevel),
            )
        }

        private fun JSONObject.optStringOrNull(key: String): String? =
            if (isNull(key)) null else optString(key, "").ifEmpty { null }
    }
}
