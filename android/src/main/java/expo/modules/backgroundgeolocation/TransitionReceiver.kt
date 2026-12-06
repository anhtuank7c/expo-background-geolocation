package expo.modules.backgroundgeolocation

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent

/**
 * Single receiver for both geofence transitions and activity transitions.
 *
 * This is the wake-up path: when the process has been killed and the device
 * leaves the stationary geofence, the OS starts the process *here*, with no
 * Activity and no React context. Everything it needs must come from
 * SharedPreferences and SQLite — see [TrackingController].
 */
class TransitionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        TrackingController.requireInit(context)

        when (intent.action) {
            ACTION_GEOFENCE -> handleGeofence(context, intent)
            ACTION_ACTIVITY -> handleActivity(intent)
        }
    }

    private fun handleGeofence(context: Context, intent: Intent) {
        val event = GeofencingEvent.fromIntent(intent) ?: return
        if (event.hasError()) {
            Log.w("ExpoBgGeo", "geofence error code ${event.errorCode}")
            return
        }
        val transition = GeofenceEngine.transitionName(event.geofenceTransition)
        val triggering = event.triggeringGeofences ?: return

        for (fence in triggering) {
            if (fence.requestId == GeofenceEngine.STATIONARY_ID) {
                if (event.geofenceTransition == Geofence.GEOFENCE_TRANSITION_EXIT) {
                    TrackingController.onStationaryExit()
                }
            } else {
                TrackingController.onUserGeofence(
                    fence.requestId, transition, event.triggeringLocation
                )
            }
        }
    }

    private fun handleActivity(intent: Intent) {
        val result = ActivityTransitionResult.extractResult(intent) ?: return
        // Only ENTER events are actionable; an EXIT from STILL and an ENTER to
        // WALKING arrive together and would double-fire.
        val entered = result.transitionEvents.lastOrNull {
            it.transitionType == com.google.android.gms.location.ActivityTransition
                .ACTIVITY_TRANSITION_ENTER
        } ?: return
        TrackingController.onActivity(
            LocationEngine.activityName(entered.activityType),
            // Activity *transitions* carry no confidence value, unlike the
            // deprecated activity-updates API. A fired transition is already
            // the system's high-confidence signal, so report it as such.
            confidence = 100,
        )
    }

    companion object {
        const val ACTION_GEOFENCE = "expo.modules.backgroundgeolocation.GEOFENCE"
        const val ACTION_ACTIVITY = "expo.modules.backgroundgeolocation.ACTIVITY"

        fun geofencePendingIntent(context: Context): PendingIntent =
            PendingIntent.getBroadcast(
                context, 0,
                Intent(context, TransitionReceiver::class.java).setAction(ACTION_GEOFENCE),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )

        fun activityPendingIntent(context: Context): PendingIntent =
            PendingIntent.getBroadcast(
                context, 1,
                Intent(context, TransitionReceiver::class.java).setAction(ACTION_ACTIVITY),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )
    }
}
