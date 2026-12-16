package expo.modules.backgroundgeolocation

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The geometry behind the location simulator (see [RouteSimulator]).
 *
 * Deliberately pure — no Android types — so the interpolation and bearing maths
 * unit-test on the JVM, the same discipline as [MotionStateMachine]. It turns a
 * polyline plus a travelled distance into a position and heading, which is all
 * the timer in [RouteSimulator] needs.
 *
 * Twin of `SimulatedTrack.swift`; keep the two line-for-line comparable.
 */
class SimulatedTrack(points: List<Point>, times: List<Long>? = null) {

    data class Point(val latitude: Double, val longitude: Double)

    data class Sample(
        val latitude: Double,
        val longitude: Double,
        val bearing: Float,
        /** Metres per second for the segment, set only by [sampleAtTime]. */
        val speed: Float = 0f,
    )

    private val pts: List<Point> = points.ifEmpty { listOf(Point(0.0, 0.0)) }

    /** Cumulative distance to the start of each point, in metres. */
    private val cumulative: DoubleArray = DoubleArray(pts.size)

    /** Total route length in metres. */
    val totalLength: Double

    /**
     * Cumulative milliseconds from the first point, when every point had a
     * recorded time (GPX `<time>`); null disables time-based sampling.
     */
    private val cumulativeTime: LongArray? =
        if (times != null && times.size == pts.size && pts.size > 1) {
            val base = times[0]
            LongArray(pts.size) { (times[it] - base).coerceAtLeast(0L) }
        } else {
            null
        }

    /** Total recorded duration in ms, or 0 when times are absent. */
    val totalDuration: Long get() = cumulativeTime?.last() ?: 0L

    init {
        var sum = 0.0
        for (i in 1 until pts.size) {
            sum += distanceMetres(pts[i - 1], pts[i])
            cumulative[i] = sum
        }
        totalLength = sum
    }

    /**
     * Position and heading at [distanceMetres] travelled from the start. The
     * distance is clamped to `[0, totalLength]`; past the end it returns the
     * final point. Heading is the great-circle bearing of the segment the point
     * falls on (the last segment at the very end).
     */
    fun sampleAt(distanceMetres: Double): Sample {
        if (pts.size == 1 || totalLength <= 0.0) {
            return Sample(pts[0].latitude, pts[0].longitude, 0f)
        }
        val d = distanceMetres.coerceIn(0.0, totalLength)
        // Find the segment [i-1, i] that contains d.
        var i = 1
        while (i < pts.size && cumulative[i] < d) i++
        if (i >= pts.size) i = pts.size - 1
        val a = pts[i - 1]
        val b = pts[i]
        val segStart = cumulative[i - 1]
        val segLen = cumulative[i] - segStart
        val f = if (segLen > 0.0) (d - segStart) / segLen else 0.0
        // Linear interpolation in lat/lng is accurate to well under a metre over
        // the short segments a route is made of, and keeps this testable.
        val lat = a.latitude + (b.latitude - a.latitude) * f
        val lng = a.longitude + (b.longitude - a.longitude) * f
        return Sample(lat, lng, bearing(a, b))
    }

    /**
     * Position, heading and instantaneous speed at [elapsedMs] into the recorded
     * timeline, clamped to `[0, totalDuration]`. Interpolates within the segment
     * whose recorded time span contains [elapsedMs]; the speed is that segment's
     * length over its recorded duration, so the pace varies as it did when
     * recorded. Falls back to the first point when no times were supplied.
     */
    fun sampleAtTime(elapsedMs: Long): Sample {
        val ct = cumulativeTime
        if (ct == null || pts.size == 1 || totalDuration <= 0L) {
            return Sample(pts[0].latitude, pts[0].longitude, 0f, 0f)
        }
        val t = elapsedMs.coerceIn(0L, totalDuration)
        var i = 1
        while (i < pts.size && ct[i] < t) i++
        if (i >= pts.size) i = pts.size - 1
        val a = pts[i - 1]
        val b = pts[i]
        val segStart = ct[i - 1]
        val segDur = ct[i] - segStart
        val f = if (segDur > 0L) (t - segStart).toDouble() / segDur else 0.0
        val lat = a.latitude + (b.latitude - a.latitude) * f
        val lng = a.longitude + (b.longitude - a.longitude) * f
        val segLen = cumulative[i] - cumulative[i - 1]
        val speed = if (segDur > 0L) (segLen / (segDur / 1000.0)).toFloat() else 0f
        return Sample(lat, lng, bearing(a, b), speed)
    }

    private fun distanceMetres(a: Point, b: Point): Double {
        val dLat = (b.latitude - a.latitude) * PI / 180.0
        val dLon = (b.longitude - a.longitude) * PI / 180.0
        val sinLat = sin(dLat / 2)
        val sinLon = sin(dLon / 2)
        val h = sinLat * sinLat +
            cos(a.latitude * PI / 180.0) * cos(b.latitude * PI / 180.0) * sinLon * sinLon
        return EARTH_RADIUS_M * 2 * atan2(sqrt(h), sqrt(1 - h))
    }

    private fun bearing(a: Point, b: Point): Float {
        val lat1 = a.latitude * PI / 180.0
        val lat2 = b.latitude * PI / 180.0
        val dLon = (b.longitude - a.longitude) * PI / 180.0
        val y = sin(dLon) * cos(lat2)
        val x = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLon)
        val deg = atan2(y, x) * 180.0 / PI
        return ((deg + 360.0) % 360.0).toFloat()
    }

    private companion object {
        const val EARTH_RADIUS_M = 6_371_000.0
    }
}
