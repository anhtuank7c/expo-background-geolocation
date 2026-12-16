package expo.modules.backgroundgeolocation

import android.location.Location
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

/**
 * Replays a route as synthetic [Location] fixes on a timer, so tracking can be
 * exercised without physically moving (see `BackgroundGeolocation.startSimulation`).
 *
 * It is a drop-in location source: [LocationEngine] starts and stops it exactly
 * where it would start and stop FusedLocationProvider, so the fixes flow through
 * the same `onLocation` path — motion machine, odometer, persistence, HTTP sync —
 * as real ones. The geometry is in the pure [SimulatedTrack]; this class only
 * owns the clock and builds the platform [Location].
 *
 * Twin of `SimulatedLocationDriver.swift`.
 */
class RouteSimulator(
    private val spec: Spec,
    private val emit: (Location) -> Unit,
) {

    data class Spec(
        val points: List<SimulatedTrack.Point>,
        /** Travel speed in metres per second. */
        val speedMps: Double,
        /** Milliseconds between emitted fixes. */
        val intervalMs: Long,
        /** Restart from the first point after the last. */
        val loop: Boolean,
        /** Reported horizontal accuracy in metres. */
        val accuracy: Float,
    )

    private val track = SimulatedTrack(spec.points)
    private val handler = Handler(Looper.getMainLooper())
    private var travelled = 0.0
    private var running = false

    private val tick = object : Runnable {
        override fun run() {
            if (!running) return
            emit(buildLocation(track.sampleAt(travelled)))
            travelled += spec.speedMps * (spec.intervalMs / 1000.0)
            if (travelled > track.totalLength) {
                if (spec.loop && track.totalLength > 0.0) {
                    travelled %= track.totalLength
                } else {
                    // Emit the final point once (done above) then stop.
                    running = false
                    return
                }
            }
            handler.postDelayed(this, spec.intervalMs)
        }
    }

    /** Idempotent: a second call while running is a no-op. */
    fun start() {
        if (running) return
        running = true
        travelled = 0.0
        handler.post(tick)
    }

    fun stop() {
        running = false
        handler.removeCallbacks(tick)
    }

    private fun buildLocation(sample: SimulatedTrack.Sample): Location =
        Location(PROVIDER).apply {
            latitude = sample.latitude
            longitude = sample.longitude
            accuracy = spec.accuracy
            bearing = sample.bearing
            speed = spec.speedMps.toFloat()
            time = System.currentTimeMillis()
            // FusedLocationProvider always sets this; some consumers reject a fix
            // without it, so mirror the real source.
            elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
        }

    private companion object {
        /** Provider name on the synthetic fix; purely informational. */
        const val PROVIDER = "simulated"
    }
}
