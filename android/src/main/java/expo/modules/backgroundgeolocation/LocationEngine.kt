package expo.modules.backgroundgeolocation

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.DetectedActivity

/**
 * Drives location hardware and activity recognition on behalf of the state
 * machine. Deliberately dumb: it starts/stops when told and forwards
 * observations. All policy lives in [MotionStateMachine].
 *
 * Continuous updates and single fixes are delegated to a [LocationProvider]
 * resolved from [Config.locationProvider] — Google Play Services' fused provider
 * or the framework LocationManager — so tracking works on GMS-free devices.
 *
 * Activity recognition stays here and is **Play-Services-only**: the framework has
 * no equivalent, so on a GMS-free device it is simply skipped and the stationary
 * geofence is the only wake mechanism (which is itself GMS-backed — see
 * [GeofenceEngine] and `TODO(gms-free-geofence)`).
 */
class LocationEngine(private val context: Context) {

    interface Listener {
        fun onLocation(location: Location)
        fun onLocationError(code: Int, message: String)
        fun onActivity(type: String, confidence: Int)
    }

    var listener: Listener? = null

    /** The provider backing the active continuous session, if any. */
    private var provider: LocationProvider? = null

    val hasForegroundPermission: Boolean
        get() = ContextCompat.checkSelfPermission(
            context, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                context, Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED

    val hasBackgroundPermission: Boolean
        get() = android.os.Build.VERSION.SDK_INT < 29 ||
            ContextCompat.checkSelfPermission(
                context, Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED

    val providersEnabled: Boolean
        get() {
            val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            return lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        }

    // -----------------------------------------------------------------------
    // Continuous updates
    // -----------------------------------------------------------------------

    fun startUpdates(config: Config, distanceFilter: Float, intervalMs: Long) {
        if (!hasForegroundPermission) {
            listener?.onLocationError(1, "Location permission not granted")
            return
        }
        val p = LocationProvider.resolve(context, config)
        provider = p
        p.startUpdates(
            config,
            distanceFilter,
            intervalMs,
            onLocation = { listener?.onLocation(it) },
            onError = { code, message -> listener?.onLocationError(code, message) },
        )
    }

    fun stopUpdates() {
        provider?.stopUpdates()
        provider = null
    }

    // -----------------------------------------------------------------------
    // Single fix
    // -----------------------------------------------------------------------

    fun requestSingleFix(
        config: Config,
        timeoutMs: Long,
        onResult: (Location?) -> Unit,
    ) {
        if (!hasForegroundPermission) {
            onResult(null)
            return
        }
        // Reuse the streaming provider if one is active; otherwise resolve a
        // throwaway one from config.
        val p = provider ?: LocationProvider.resolve(context, config)
        p.requestSingleFix(config, timeoutMs, onResult)
    }

    // -----------------------------------------------------------------------
    // Activity recognition (Play Services only — no framework equivalent)
    // -----------------------------------------------------------------------

    @SuppressLint("MissingPermission")
    fun startActivityUpdates(config: Config) {
        if (config.disableMotionActivityUpdates) return
        // ActivityRecognition is a Play Services API with no framework fallback.
        // On a GMS-free device there is nothing to start; the state machine falls
        // back to the stationary geofence alone.
        if (!LocationProvider.isGmsAvailable(context)) return
        if (android.os.Build.VERSION.SDK_INT >= 29 &&
            ContextCompat.checkSelfPermission(
                context, Manifest.permission.ACTIVITY_RECOGNITION
            ) != PackageManager.PERMISSION_GRANTED
        ) return

        val transitions = TRACKED_ACTIVITIES.flatMap { activity ->
            listOf(
                ActivityTransition.Builder()
                    .setActivityType(activity)
                    .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER)
                    .build(),
                ActivityTransition.Builder()
                    .setActivityType(activity)
                    .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_EXIT)
                    .build(),
            )
        }
        ActivityRecognition.getClient(context)
            .requestActivityTransitionUpdates(
                ActivityTransitionRequest(transitions),
                TransitionReceiver.activityPendingIntent(context),
            )
    }

    fun stopActivityUpdates() {
        if (!LocationProvider.isGmsAvailable(context)) return
        runCatching {
            ActivityRecognition.getClient(context)
                .removeActivityTransitionUpdates(TransitionReceiver.activityPendingIntent(context))
        }
    }

    companion object {
        private val TRACKED_ACTIVITIES = listOf(
            DetectedActivity.STILL,
            DetectedActivity.WALKING,
            DetectedActivity.RUNNING,
            DetectedActivity.ON_BICYCLE,
            DetectedActivity.IN_VEHICLE,
        )

        fun activityName(type: Int): String = when (type) {
            DetectedActivity.STILL -> "still"
            DetectedActivity.WALKING -> "walking"
            DetectedActivity.RUNNING -> "running"
            DetectedActivity.ON_BICYCLE -> "on_bicycle"
            DetectedActivity.IN_VEHICLE -> "in_vehicle"
            DetectedActivity.ON_FOOT -> "on_foot"
            else -> "unknown"
        }
    }
}
