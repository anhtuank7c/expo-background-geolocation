package expo.modules.liveupdate

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.graphics.drawable.Icon
import android.os.Build
import androidx.annotation.RequiresApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

private const val CHANNEL_ID = "delivery_live_update"
private const val NOTIFICATION_ID = 7312

// Accent used for the single route segment + tracker (matches the app's blue).
private const val ROUTE_COLOR = 0xFF2563EB.toInt()

/**
 * The Android counterpart to the iOS Live Activity: a promoted ongoing
 * notification (Android 16 / API 36 "Live Update") with a [Notification.ProgressStyle]
 * progress bar showing the driver's route progress, a counting-down ETA, and a
 * status-bar chip. Everything is gated on API 36 + the promoted-notification
 * permission; below that `isSupported()` is false and the calls no-op (the driver
 * just has the library's ongoing tracking notification).
 */
class LiveUpdateModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  override fun definition() = ModuleDefinition {
    Name("LiveUpdate")

    Function("isSupported") { isSupported() }

    Function("start") {
        orderTitle: String, status: String, etaSeconds: Double, distanceText: String, moving: Boolean, progress: Int ->
      if (isSupported()) {
        ensureChannel()
        post(orderTitle, status, etaSeconds, distanceText, moving, progress)
      }
      // One Live Update at a time; the fixed id is the handle for update/end.
      NOTIFICATION_ID.toString()
    }

    AsyncFunction("update") {
        _id: String, orderTitle: String, status: String, etaSeconds: Double, distanceText: String, moving: Boolean, progress: Int ->
      // Re-posting the same id updates the live notification in place.
      if (isSupported()) {
        ensureChannel()
        post(orderTitle, status, etaSeconds, distanceText, moving, progress)
      }
    }

    AsyncFunction("end") { _id: String ->
      notificationManager().cancel(NOTIFICATION_ID)
    }
  }

  private fun notificationManager(): NotificationManager =
    context.getSystemService(NotificationManager::class.java)

  private fun isSupported(): Boolean {
    if (Build.VERSION.SDK_INT < 36) return false
    val nm = notificationManager()
    // areNotificationsEnabled covers POST_NOTIFICATIONS; canPostPromotedNotifications
    // covers POST_PROMOTED_NOTIFICATIONS + the per-app Live Updates toggle.
    return nm.areNotificationsEnabled() && nm.canPostPromotedNotifications()
  }

  private fun ensureChannel() {
    val nm = notificationManager()
    if (nm.getNotificationChannel(CHANNEL_ID) == null) {
      // A Live Update may not use IMPORTANCE_MIN; DEFAULT is fine and keeps it quiet
      // after the first post because we re-use the same notification id.
      val channel =
        NotificationChannel(CHANNEL_ID, "Delivery live updates", NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = "Shows the active delivery's ETA and progress"
          setShowBadge(false)
        }
      nm.createNotificationChannel(channel)
    }
  }

  @RequiresApi(36)
  private fun post(
    orderTitle: String,
    status: String,
    etaSeconds: Double,
    distanceText: String,
    moving: Boolean,
    progress: Int,
  ) {
    val pct = progress.coerceIn(0, 100)

    // System drawables keep this module self-contained (no bundled res/). A real
    // app would ship a white, status-bar-ready small icon and a vehicle tracker.
    val trackerIcon = Icon.createWithResource("android", android.R.drawable.ic_menu_directions)
    val smallIcon = Icon.createWithResource("android", android.R.drawable.ic_menu_mylocation)

    // One segment spans the whole route; the tracker icon sits at `pct` along it.
    val style =
      Notification.ProgressStyle()
        .setStyledByProgress(false)
        .setProgress(pct)
        .setProgressTrackerIcon(trackerIcon)
        .setProgressSegments(listOf(Notification.ProgressStyle.Segment(100).setColor(ROUTE_COLOR)))

    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val contentIntent =
      launch?.let {
        PendingIntent.getActivity(
          context,
          0,
          it,
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
      }

    val builder =
      Notification.Builder(context, CHANNEL_ID)
        .setSmallIcon(smallIcon)
        .setContentTitle(orderTitle)
        .setContentText(if (distanceText.isNotEmpty()) "$status · $distanceText" else status)
        .setOngoing(true)
        .setStyle(style)
        // Ask the system to promote this to a Live Update (status-bar chip + lock screen).
        .setRequestPromotedOngoing(true)
        // The glanceable chip text.
        .setShortCriticalText(if (etaSeconds > 0) "${(etaSeconds / 60).roundToInt()} min" else "…")

    contentIntent?.let { builder.setContentIntent(it) }

    if (etaSeconds > 0 && moving) {
      // A live countdown to arrival, the Android analogue of the iOS .timer ETA.
      builder
        .setWhen(System.currentTimeMillis() + (etaSeconds * 1000).toLong())
        .setUsesChronometer(true)
        .setChronometerCountDown(true)
    } else {
      builder.setShowWhen(false)
    }

    notificationManager().notify(NOTIFICATION_ID, builder.build())
  }
}
