package expo.modules.backgroundgeolocation

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/**
 * The source of continuous location updates and single fixes, abstracted so the
 * same [LocationEngine] can drive either Google Play Services' fused provider or
 * the framework [LocationManager]. Modelled on `expo-location/next`'s pluggable
 * `LocationProvider` (Gms / Android / Fallback).
 *
 * Why this exists: GMS-free devices (Huawei outside China, de-Googled ROMs, bare
 * AOSP) are a real segment for this library's audience, and Play Services is not
 * a hard requirement for *location* — only for activity recognition and
 * geofencing, which have no framework equivalent (see [GeofenceEngine]).
 *
 * `play-services-location` is still a normal `implementation` dependency, so the
 * GMS classes are always compiled in; the choice here is purely a **runtime** one
 * — the same trade-off `expo-location/next` makes. A truly Play-Services-free
 * *binary* (no GMS classes at all) would need the dependency moved to
 * `compileOnly` behind reflection, which is out of scope here.
 */
interface LocationProvider {
    /** Stable short name, surfaced for diagnostics. */
    val name: String

    /**
     * Whether this provider can run on this device right now. For GMS this means
     * Play Services is installed and up to date; the framework provider is always
     * available. The factory consults this to resolve `"auto"`.
     */
    val isAvailable: Boolean

    fun startUpdates(
        config: Config,
        distanceFilter: Float,
        intervalMs: Long,
        onLocation: (Location) -> Unit,
        onError: (Int, String) -> Unit,
    )

    fun stopUpdates()

    /** Resolve a single fix, or `null` on timeout / unavailability. */
    fun requestSingleFix(config: Config, timeoutMs: Long, onResult: (Location?) -> Unit)

    /** Which concrete provider a [Config.locationProvider] value resolves to. */
    enum class Choice { GMS, ANDROID }

    companion object {
        /**
         * Pure selection, split out so it is unit-testable without a device:
         * - `"gms"` → [Choice.GMS] (explicit; its calls fail if Play Services is
         *   absent — the non-falling-back choice);
         * - `"android"` → [Choice.ANDROID] (framework LocationManager);
         * - `"auto"` (default, and any unknown value) → GMS when available, else
         *   the framework provider — mirroring `expo-location/next`'s default
         *   `Fallback([Gms, Android])`.
         */
        fun choose(requested: String, gmsAvailable: Boolean): Choice =
            when (requested.lowercase()) {
                "gms" -> Choice.GMS
                "android" -> Choice.ANDROID
                else -> if (gmsAvailable) Choice.GMS else Choice.ANDROID
            }

        /** Instantiate the provider named by [Config.locationProvider]. */
        fun resolve(context: Context, config: Config): LocationProvider =
            when (choose(config.locationProvider, isGmsAvailable(context))) {
                Choice.GMS -> GmsLocationProvider(context)
                Choice.ANDROID -> AndroidLocationProvider(context)
            }

        /** True when Play Services is present and current. */
        fun isGmsAvailable(context: Context): Boolean =
            GoogleApiAvailability.getInstance()
                .isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS
    }
}

/**
 * Play Services' FusedLocationProviderClient — the primary provider. This is the
 * original [LocationEngine] hardware path, unchanged in behaviour.
 */
class GmsLocationProvider(private val context: Context) : LocationProvider {
    override val name = "gms"
    override val isAvailable: Boolean get() = LocationProvider.isGmsAvailable(context)

    private val fused: FusedLocationProviderClient by lazy {
        LocationServices.getFusedLocationProviderClient(context)
    }
    private var callback: LocationCallback? = null

    @SuppressLint("MissingPermission")
    override fun startUpdates(
        config: Config,
        distanceFilter: Float,
        intervalMs: Long,
        onLocation: (Location) -> Unit,
        onError: (Int, String) -> Unit,
    ) {
        stopUpdates()
        val request = LocationRequest.Builder(priorityFor(config.desiredAccuracy), intervalMs)
            .setMinUpdateDistanceMeters(distanceFilter)
            // Never deliver faster than half the nominal interval; without this the
            // fused provider will happily flood us with other apps' fixes. An
            // explicit fastestLocationUpdateInterval overrides that default.
            .setMinUpdateIntervalMillis(
                if (config.fastestLocationUpdateInterval > 0) config.fastestLocationUpdateInterval
                else intervalMs / 2
            )
            .setWaitForAccurateLocation(config.desiredAccuracy <= DESIRED_ACCURACY_NAVIGATION)
            .build()

        val cb = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.locations.forEach(onLocation)
            }
        }
        callback = cb
        fused.requestLocationUpdates(request, cb, Looper.getMainLooper())
            .addOnFailureListener { error ->
                onError(0, error.message ?: "requestLocationUpdates failed")
            }
    }

    override fun stopUpdates() {
        callback?.let { fused.removeLocationUpdates(it) }
        callback = null
    }

    @SuppressLint("MissingPermission")
    override fun requestSingleFix(config: Config, timeoutMs: Long, onResult: (Location?) -> Unit) {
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

    private fun priorityFor(desiredAccuracy: Int): Int = when {
        desiredAccuracy <= -1 -> Priority.PRIORITY_HIGH_ACCURACY
        desiredAccuracy <= 100 -> Priority.PRIORITY_BALANCED_POWER_ACCURACY
        desiredAccuracy <= 1000 -> Priority.PRIORITY_LOW_POWER
        else -> Priority.PRIORITY_PASSIVE
    }

    private companion object {
        const val DESIRED_ACCURACY_NAVIGATION = -2
    }
}

/**
 * The framework [LocationManager], via the AndroidX `*Compat` wrappers so one call
 * covers every API level. Used when Play Services is absent or the app forces
 * `locationProvider: "android"`. No Play Services involved.
 *
 * It resolves a concrete provider from the desired accuracy, then downgrades
 * through FUSED → GPS → NETWORK → PASSIVE until it finds one the device actually
 * has enabled — the same ladder `expo-location/next`'s Android provider walks.
 */
class AndroidLocationProvider(private val context: Context) : LocationProvider {
    override val name = "android"
    override val isAvailable = true

    private val lm: LocationManager
        get() = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val main = Handler(Looper.getMainLooper())
    private var listener: LocationListenerCompat? = null

    @SuppressLint("MissingPermission")
    override fun startUpdates(
        config: Config,
        distanceFilter: Float,
        intervalMs: Long,
        onLocation: (Location) -> Unit,
        onError: (Int, String) -> Unit,
    ) {
        stopUpdates()
        val provider = resolveProvider(config.desiredAccuracy)
        if (provider == null) {
            onError(2, "No enabled location provider")
            return
        }
        val request = LocationRequestCompat.Builder(intervalMs)
            .setQuality(qualityFor(config.desiredAccuracy))
            .setMinUpdateDistanceMeters(distanceFilter)
            .setMinUpdateIntervalMillis(
                if (config.fastestLocationUpdateInterval > 0) config.fastestLocationUpdateInterval
                else intervalMs / 2
            )
            .build()
        val l = LocationListenerCompat { location -> onLocation(location) }
        listener = l
        runCatching {
            LocationManagerCompat.requestLocationUpdates(lm, provider, request, l, Looper.getMainLooper())
        }.onFailure {
            listener = null
            onError(0, it.message ?: "requestLocationUpdates failed")
        }
    }

    override fun stopUpdates() {
        listener?.let { LocationManagerCompat.removeUpdates(lm, it) }
        listener = null
    }

    @SuppressLint("MissingPermission")
    override fun requestSingleFix(config: Config, timeoutMs: Long, onResult: (Location?) -> Unit) {
        val provider = resolveProvider(config.desiredAccuracy)
        if (provider == null) {
            onResult(null)
            return
        }
        // getCurrentLocation can hang forever without a fix, so race it against a
        // timeout that falls back to the last known position.
        val lastKnown = runCatching { lm.getLastKnownLocation(provider) }.getOrNull()
        val signal = CancellationSignal()
        var settled = false
        val timeout = Runnable {
            if (settled) return@Runnable
            settled = true
            signal.cancel()
            onResult(lastKnown)
        }
        main.postDelayed(timeout, timeoutMs)
        runCatching {
            LocationManagerCompat.getCurrentLocation(
                lm, provider, signal, ContextCompat.getMainExecutor(context)
            ) { location ->
                if (settled) return@getCurrentLocation
                settled = true
                main.removeCallbacks(timeout)
                onResult(location ?: lastKnown)
            }
        }.onFailure {
            if (!settled) {
                settled = true
                main.removeCallbacks(timeout)
                onResult(lastKnown)
            }
        }
    }

    /**
     * Preferred provider for the accuracy, downgraded to the first one the device
     * has enabled. FUSED_PROVIDER exists only on API 31+. Returns null when no
     * provider is enabled at all (location services off).
     */
    private fun resolveProvider(desiredAccuracy: Int): String? {
        val preferred = when {
            desiredAccuracy <= 100 ->
                if (Build.VERSION.SDK_INT >= 31) LocationManager.FUSED_PROVIDER
                else LocationManager.GPS_PROVIDER
            desiredAccuracy <= 1000 -> LocationManager.NETWORK_PROVIDER
            else -> LocationManager.PASSIVE_PROVIDER
        }
        val ladder = listOf(
            preferred,
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.PASSIVE_PROVIDER,
        )
        return ladder.firstOrNull { p ->
            runCatching { lm.isProviderEnabled(p) }.getOrDefault(false)
        }
    }

    private fun qualityFor(desiredAccuracy: Int): Int = when {
        desiredAccuracy <= -1 -> LocationRequestCompat.QUALITY_HIGH_ACCURACY
        desiredAccuracy <= 100 -> LocationRequestCompat.QUALITY_BALANCED_POWER_ACCURACY
        else -> LocationRequestCompat.QUALITY_LOW_POWER
    }
}
