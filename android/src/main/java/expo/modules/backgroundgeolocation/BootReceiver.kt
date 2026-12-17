package expo.modules.backgroundgeolocation

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import expo.modules.backgroundgeolocation.Config.Companion.isEnabled

/**
 * Resumes tracking after reboot or app update, when `startOnBoot` is set.
 *
 * Caveat worth knowing before relying on this: a BOOT_COMPLETED receiver runs
 * with the app in the background, so starting a *location* foreground service
 * from here only works when ACCESS_BACKGROUND_LOCATION has been granted. If it
 * has not, we restore geofence monitoring only and leave full tracking for the
 * next app launch.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action !in BOOT_ACTIONS) return

        TrackingController.requireInit(context)
        val config = TrackingController.currentConfig()
        if (!config.startOnBoot || !context.isEnabled) return

        val engine = LocationEngine(context)
        if (engine.hasBackgroundPermission) {
            // resume(), not start(): the session is already enabled and its
            // motion state was just restored, so start() would be a no-op (it
            // only arms from STOPPED). resume() re-arms for the restored state.
            TrackingController.resume()
        } else {
            // Geofences survive reboot in our own DB but not in the OS, so
            // re-register them even when we cannot start the service.
            TrackingController.geofences.syncUserGeofences(
                TrackingController.locations.geofences()
            )
        }
    }

    private companion object {
        val BOOT_ACTIONS = setOf(
            Intent.ACTION_BOOT_COMPLETED,
            "android.intent.action.QUICKBOOT_POWERON",
            Intent.ACTION_MY_PACKAGE_REPLACED,
        )
    }
}
