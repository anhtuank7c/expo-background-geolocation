package expo.modules.backgroundgeolocation

import android.annotation.SuppressLint
import android.content.Context
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingClient
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices

/**
 * OS geofence registration.
 *
 * Two distinct uses, kept separate on purpose:
 *
 *  1. **The stationary geofence** — one internal fence, id [STATIONARY_ID],
 *     placed around the last known fix while STATIONARY. Its exit is what wakes
 *     tracking back up.
 *  2. **User geofences** — the public addGeofence API.
 *
 * Android caps an app at 100 simultaneously-monitored geofences. Beyond that,
 * [TrackingController.repageGeofences] monitors only the N nearest plus a
 * proximity fence and re-pages as the device moves ("geofence paging"); the
 * `take(MAX_OS_GEOFENCES - 1)` below is just the safety-net cap. This engine
 * stays dumb — it registers exactly what it is handed; the paging decision is
 * the pure [GeofencePager].
 */
class GeofenceEngine(private val context: Context) {

    private val client: GeofencingClient by lazy {
        LocationServices.getGeofencingClient(context)
    }

    // TODO(oem-wake): this stationary fence is the primary wake trigger, but on
    // battery-optimizing OEMs it does not fire. Device test (2026-12-06, Redmi Note
    // 8 Pro / MIUI, API 30): with the app backgrounded, screen off, NOT whitelisted
    // and autostart off, a real out-and-back walk produced ZERO geofence-exit AND
    // ZERO activity-transition broadcasts — the app never woke. The registration,
    // TransitionReceiver, the activity backstop and the resume path are all correct
    // (changePace(true) resumes end to end), so the failure is the OS/OEM not
    // delivering background PendingIntent broadcasts to an app without a
    // battery-optimization exemption. Needed: a first-class request to disable
    // battery optimization / allow autostart (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS
    // + OEM-specific autostart guidance in docs), and/or a low-power keep-alive
    // location request while STATIONARY instead of relying on geofence/activity wake.
    // Whether the wake fires WITH the exemption is not yet confirmed on this device.
    @SuppressLint("MissingPermission")
    fun setStationaryGeofence(latitude: Double, longitude: Double, radius: Float) {
        clearStationaryGeofence()
        val fence = Geofence.Builder()
            .setRequestId(STATIONARY_ID)
            .setCircularRegion(latitude, longitude, radius)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            // EXIT only: entering our own stationary fence is meaningless.
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT)
            // Suppress the initial-state callback; we know we are inside it.
            .setLoiteringDelay(0)
            .build()

        val request = GeofencingRequest.Builder()
            .setInitialTrigger(0)
            .addGeofence(fence)
            .build()

        client.addGeofences(request, TransitionReceiver.geofencePendingIntent(context))
    }

    fun clearStationaryGeofence() {
        runCatching { client.removeGeofences(listOf(STATIONARY_ID)) }
    }

    @SuppressLint("MissingPermission")
    fun syncUserGeofences(records: List<GeofenceRecord>) {
        if (records.isEmpty()) return
        // Paging (nearest-N + proximity fence + geofenceschange) is decided by
        // GeofencePager and driven by TrackingController.repageGeofences; this
        // take() is only a safety-net cap for a direct caller that bypasses it.
        val fences = records.take(MAX_OS_GEOFENCES - 1).map { record ->
            var transitions = 0
            if (record.notifyOnEntry) transitions = transitions or Geofence.GEOFENCE_TRANSITION_ENTER
            if (record.notifyOnExit) transitions = transitions or Geofence.GEOFENCE_TRANSITION_EXIT
            if (record.notifyOnDwell) transitions = transitions or Geofence.GEOFENCE_TRANSITION_DWELL
            if (transitions == 0) transitions = Geofence.GEOFENCE_TRANSITION_ENTER

            Geofence.Builder()
                .setRequestId(record.identifier)
                .setCircularRegion(record.latitude, record.longitude, record.radius)
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(transitions)
                .setLoiteringDelay(record.loiteringDelay)
                .build()
        }

        // geofenceInitialTriggerEntry: whether a fence fires immediately if the
        // device is already inside it when registered (default true).
        val initialTrigger =
            if (TrackingController.currentConfig().geofenceInitialTriggerEntry)
                GeofencingRequest.INITIAL_TRIGGER_ENTER
            else 0
        val request = GeofencingRequest.Builder()
            .setInitialTrigger(initialTrigger)
            .addGeofences(fences)
            .build()

        client.addGeofences(request, TransitionReceiver.geofencePendingIntent(context))
    }

    fun removeUserGeofences(identifiers: List<String>) {
        if (identifiers.isEmpty()) return
        runCatching { client.removeGeofences(identifiers) }
    }

    fun removeAll() {
        runCatching { client.removeGeofences(TransitionReceiver.geofencePendingIntent(context)) }
    }

    companion object {
        const val STATIONARY_ID = "__expo_bg_geo_stationary__"
        // The enclosing "proximity" fence of the paging algorithm; exiting it
        // re-pages. Reserved id, never a user geofence. See GeofencePager.
        const val PROXIMITY_ID = "__expo_bg_geo_proximity__"
        const val MAX_OS_GEOFENCES = 100

        fun transitionName(transition: Int): String = when (transition) {
            Geofence.GEOFENCE_TRANSITION_ENTER -> "ENTER"
            Geofence.GEOFENCE_TRANSITION_EXIT -> "EXIT"
            Geofence.GEOFENCE_TRANSITION_DWELL -> "DWELL"
            else -> "UNKNOWN"
        }
    }
}
