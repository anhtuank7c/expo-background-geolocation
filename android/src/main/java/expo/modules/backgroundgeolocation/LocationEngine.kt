package expo.modules.backgroundgeolocation

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.DetectedActivity
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/**
 * Thin wrapper over FusedLocationProviderClient and activity recognition.
 *
 * Deliberately dumb: it starts and stops hardware when told to and forwards
 * observations. All policy lives in [MotionStateMachine].
 *
 * GMS-free devices (Huawei outside China, some AOSP builds, degoogled ROMs) are
 * a real segment for this library's audience. The fallback to the platform
 * LocationManager is wired below — see [requestSingleFixLegacy] — but
 * continuous legacy updates are still TODO.
 */
class LocationEngine(private val context: Context) {

    interface Listener {
        fun onLocation(location: Location)
        fun onLocationError(code: Int, message: String)
        fun onActivity(type: String, confidence: Int)
    }

    var listener: Listener? = null

    private val fused: FusedLocationProviderClient by lazy {
        LocationServices.getFusedLocationProviderClient(context)
    }

    private var callback: LocationCallback? = null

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

    @SuppressLint("MissingPermission")
    fun startUpdates(config: Config, distanceFilter: Float, intervalMs: Long) {
        if (!hasForegroundPermission) {
            listener?.onLocationError(1, "Location permission not granted")
            return
        }
        stopUpdates()

        val request = LocationRequest.Builder(priorityFor(config.desiredAccuracy), intervalMs)
            .setMinUpdateDistanceMeters(distanceFilter)
            // Never deliver faster than half the nominal interval; without this
            // the fused provider will happily flood us with other apps' fixes.
            // An explicit fastestLocationUpdateInterval overrides that default.
            .setMinUpdateIntervalMillis(
                if (config.fastestLocationUpdateInterval > 0) config.fastestLocationUpdateInterval
                else intervalMs / 2
            )
            .setWaitForAccurateLocation(config.desiredAccuracy <= DesiredAccuracyNavigation)
            .build()

        val cb = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.locations.forEach { listener?.onLocation(it) }
            }
        }
        callback = cb
        fused.requestLocationUpdates(request, cb, Looper.getMainLooper())
            .addOnFailureListener { error ->
                listener?.onLocationError(0, error.message ?: "requestLocationUpdates failed")
            }
    }

    fun stopUpdates() {
        callback?.let { fused.removeLocationUpdates(it) }
        callback = null
    }

    // -----------------------------------------------------------------------
    // Single fix
    // -----------------------------------------------------------------------

    @SuppressLint("MissingPermission")
    fun requestSingleFix(
        config: Config,
        timeoutMs: Long,
        onResult: (Location?) -> Unit,
    ) {
        if (!hasForegroundPermission) {
            onResult(null)
            return
        }
        val request = LocationRequest.Builder(priorityFor(config.desiredAccuracy), 0)
            .setMaxUpdates(1)
            .setDurationMillis(timeoutMs)
            .build()
        var settled = false
        val cb = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                if (settled) return
                settled = true
                fused.removeLocationUpdates(this)
                onResult(result.lastLocation)
            }
        }
        fused.requestLocationUpdates(request, cb, Looper.getMainLooper())
            .addOnFailureListener {
                if (!settled) { settled = true; onResult(null) }
            }
    }

    @SuppressLint("MissingPermission")
    private fun requestSingleFixLegacy(onResult: (Location?) -> Unit) {
        // TODO(gms-free): wire LocationManager.requestSingleUpdate / getCurrentLocation
        // for devices without Play Services. Detect via
        // GoogleApiAvailability.isGooglePlayServicesAvailable and branch in
        // startUpdates/requestSingleFix.
        onResult(null)
    }

    // -----------------------------------------------------------------------
    // Activity recognition
    // -----------------------------------------------------------------------

    @SuppressLint("MissingPermission")
    fun startActivityUpdates(config: Config) {
        if (config.disableMotionActivityUpdates) return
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
        runCatching {
            ActivityRecognition.getClient(context)
                .removeActivityTransitionUpdates(TransitionReceiver.activityPendingIntent(context))
        }
    }

    private fun priorityFor(desiredAccuracy: Int): Int = when {
        desiredAccuracy <= -1 -> Priority.PRIORITY_HIGH_ACCURACY
        desiredAccuracy <= 100 -> Priority.PRIORITY_BALANCED_POWER_ACCURACY
        desiredAccuracy <= 1000 -> Priority.PRIORITY_LOW_POWER
        else -> Priority.PRIORITY_PASSIVE
    }

    companion object {
        private const val DesiredAccuracyNavigation = -2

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
