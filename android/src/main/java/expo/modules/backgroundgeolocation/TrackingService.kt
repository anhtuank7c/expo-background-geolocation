package expo.modules.backgroundgeolocation

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import expo.modules.backgroundgeolocation.Config.Companion.isEnabled

/**
 * Foreground service that keeps the process alive while tracking.
 *
 * ## Why the service stays up even while STATIONARY
 *
 * The intuitive design is to stop the service when the device goes stationary
 * and restart it on the geofence exit. Don't: apps targeting Android 12+ cannot
 * start a foreground service from the background, and a *location* foreground
 * service specifically cannot be created while the app is backgrounded unless
 * ACCESS_BACKGROUND_LOCATION is granted. Relying on that restart path is how
 * tracking silently dies on real devices.
 *
 * So the service runs for the whole tracking session. The battery saving comes
 * from [LocationEngine.stopUpdates] — the location hardware is off while
 * stationary — not from killing the service. An idle foreground service with no
 * wakelock and no location request costs almost nothing.
 */
class TrackingService : Service() {

    override fun onCreate() {
        super.onCreate()
        TrackingController.requireInit(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            TrackingController.stop()
            return START_NOT_STICKY
        }

        val config = TrackingController.currentConfig()
        startForegroundCompat(buildNotification(this, config, isMoving = true))

        // A null intent is the START_STICKY relaunch after a process kill:
        // nothing called start(), and initialize() only restored in-memory
        // state, so re-arm the location engine / stationary geofence for the
        // restored motion state. A normal start carries a (non-null) intent and
        // has already armed tracking via the controller, so skip it there.
        if (intent == null) {
            TrackingController.resume()
        }

        // START_STICKY so the OS recreates us after a low-memory kill.
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // The user swiped the app away. Honour stopOnTerminate.
        if (TrackingController.currentConfig().stopOnTerminate) {
            TrackingController.stop()
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundCompat(notification: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            // ForegroundServiceStartNotAllowedException (Android 12+) and
            // SecurityException (missing FOREGROUND_SERVICE_LOCATION on 14+)
            // both land here. Surface it rather than dying silently.
            Log.e("ExpoBgGeo", "startForeground failed: ${e.message}", e)
            TrackingController.emit(
                "locationerror",
                mapOf("code" to 0, "message" to "Foreground service refused: ${e.message}")
            )
            stopSelf()
        }
    }

    companion object {
        private const val NOTIFICATION_ID = 0xB6E0
        const val ACTION_STOP = "expo.modules.backgroundgeolocation.STOP"

        fun start(context: Context) {
            val intent = Intent(context, TrackingService::class.java)
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (e: Exception) {
                Log.e("ExpoBgGeo", "startForegroundService refused: ${e.message}", e)
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, TrackingService::class.java))
        }

        /** Swap the notification text when the motion state changes. */
        fun updateNotification(context: Context, isMoving: Boolean) {
            if (!context.isEnabled) return
            val manager =
                context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            runCatching {
                manager.notify(
                    NOTIFICATION_ID,
                    buildNotification(context, TrackingController.currentConfig(), isMoving)
                )
            }
        }

        private fun buildNotification(
            context: Context,
            config: Config,
            isMoving: Boolean,
        ): Notification {
            ensureChannel(context, config)

            val launchIntent = context.packageManager
                .getLaunchIntentForPackage(context.packageName)
                ?.apply { flags = Intent.FLAG_ACTIVITY_SINGLE_TOP }
            val contentIntent = launchIntent?.let {
                PendingIntent.getActivity(
                    context, 0, it,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            }

            val title = config.notificationTitle ?: applicationLabel(context)
            val builder = NotificationCompat.Builder(context, config.notificationChannelId)
                .setContentTitle(title)
                .setContentText(config.notificationText)
                .setSmallIcon(resolveSmallIcon(context, config))
                .apply { resolveLargeIcon(context, config)?.let { setLargeIcon(it) } }
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(config.notificationPriority)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setShowWhen(false)

            contentIntent?.let { builder.setContentIntent(it) }
            config.notificationColor?.let { hex ->
                runCatching { builder.setColor(Color.parseColor(hex)) }
            }

            if (!config.notificationHideStopAction) {
                val stopIntent = PendingIntent.getService(
                    context, 1,
                    Intent(context, TrackingService::class.java).setAction(ACTION_STOP),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                builder.addAction(0, "Stop", stopIntent)
            }

            return builder.build()
        }

        private fun ensureChannel(context: Context, config: Config) {
            if (Build.VERSION.SDK_INT < 26) return
            val manager =
                context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(config.notificationChannelId) != null) return
            manager.createNotificationChannel(
                NotificationChannel(
                    config.notificationChannelId,
                    config.notificationChannelName,
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    setShowBadge(false)
                    enableVibration(false)
                    setSound(null, null)
                }
            )
        }

        /**
         * Falls back to the app icon. A foreground-service notification with a
         * missing icon resource throws at post time, which would take tracking
         * down with it — so never trust the configured name blindly.
         */
        private fun resolveSmallIcon(context: Context, config: Config): Int {
            config.notificationSmallIcon?.let { name ->
                val id = context.resources.getIdentifier(name, "drawable", context.packageName)
                if (id != 0) return id
                val mipmap = context.resources.getIdentifier(name, "mipmap", context.packageName)
                if (mipmap != 0) return mipmap
                Log.w("ExpoBgGeo", "notification.smallIcon '$name' not found; using app icon")
            }
            return context.applicationInfo.icon
        }

        /**
         * Large icon for the notification, decoded from a drawable/mipmap named
         * by config. Null (the default) leaves the notification without one.
         */
        private fun resolveLargeIcon(context: Context, config: Config): Bitmap? {
            val name = config.notificationLargeIcon ?: return null
            var id = context.resources.getIdentifier(name, "drawable", context.packageName)
            if (id == 0) id = context.resources.getIdentifier(name, "mipmap", context.packageName)
            if (id == 0) {
                Log.w("ExpoBgGeo", "notification.largeIcon '$name' not found; ignoring")
                return null
            }
            return runCatching { BitmapFactory.decodeResource(context.resources, id) }.getOrNull()
        }

        private fun applicationLabel(context: Context): String =
            runCatching {
                context.packageManager
                    .getApplicationLabel(context.applicationInfo)
                    .toString()
            }.getOrDefault("Location")
    }
}
