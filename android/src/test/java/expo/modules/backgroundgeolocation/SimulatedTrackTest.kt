package expo.modules.backgroundgeolocation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure route-geometry tests — no device. Points run east of (0,0) along the
 * equator, where 0.001 deg lon ~ 111 m, so distance grows with longitude.
 */
class SimulatedTrackTest {

    private fun p(lat: Double, lon: Double) = SimulatedTrack.Point(lat, lon)

    @Test
    fun `total length sums the segments`() {
        // Two ~111 m segments along the equator.
        val track = SimulatedTrack(listOf(p(0.0, 0.0), p(0.0, 0.001), p(0.0, 0.002)))
        assertEquals(222.0, track.totalLength, 2.0)
    }

    @Test
    fun `start and end clamp to the endpoints`() {
        val track = SimulatedTrack(listOf(p(0.0, 0.0), p(0.0, 0.002)))
        val start = track.sampleAt(0.0)
        assertEquals(0.0, start.longitude, 1e-9)
        // Past the end clamps to the final point.
        val end = track.sampleAt(track.totalLength + 1000.0)
        assertEquals(0.002, end.longitude, 1e-9)
    }

    @Test
    fun `midpoint interpolates halfway along a single segment`() {
        val track = SimulatedTrack(listOf(p(0.0, 0.0), p(0.0, 0.002)))
        val mid = track.sampleAt(track.totalLength / 2)
        assertEquals(0.001, mid.longitude, 1e-6)
        assertEquals(0.0, mid.latitude, 1e-9)
    }

    @Test
    fun `eastward travel bears roughly 90 degrees`() {
        val track = SimulatedTrack(listOf(p(0.0, 0.0), p(0.0, 0.002)))
        val sample = track.sampleAt(10.0)
        assertEquals(90.0, sample.bearing.toDouble(), 1.0)
    }

    @Test
    fun `a single point degrades gracefully`() {
        val track = SimulatedTrack(listOf(p(12.0, 34.0)))
        assertEquals(0.0, track.totalLength, 1e-9)
        val s = track.sampleAt(500.0)
        assertEquals(12.0, s.latitude, 1e-9)
        assertEquals(34.0, s.longitude, 1e-9)
        assertEquals(0f, s.bearing)
    }

    @Test
    fun `crossing a vertex picks the second segment bearing`() {
        // East then north: a point just past the first vertex should bear north.
        val track = SimulatedTrack(listOf(p(0.0, 0.0), p(0.0, 0.001), p(0.001, 0.001)))
        val firstLeg = track.sampleAt(10.0)
        assertEquals(90.0, firstLeg.bearing.toDouble(), 1.0)
        val secondLeg = track.sampleAt(track.totalLength - 10.0)
        assertTrue(
            "expected a northward bearing, got ${secondLeg.bearing}",
            secondLeg.bearing < 1.0 || secondLeg.bearing > 359.0,
        )
    }

    // --- recorded-time sampling (honour GPX <time>) ---

    @Test
    fun `without times, time sampling has no duration and holds the start`() {
        val track = SimulatedTrack(listOf(p(0.0, 0.0), p(0.0, 0.002)))
        assertEquals(0L, track.totalDuration)
        val s = track.sampleAtTime(5_000L)
        assertEquals(0.0, s.longitude, 1e-9)
        assertEquals(0f, s.speed)
    }

    @Test
    fun `recorded time interpolates by elapsed, not distance`() {
        // Equal-length legs, but the first took 10 s and the second 1 s: at the
        // recorded 10 s mark we should be at the vertex, not the midpoint.
        val track = SimulatedTrack(
            listOf(p(0.0, 0.0), p(0.0, 0.001), p(0.0, 0.002)),
            listOf(0L, 10_000L, 11_000L),
        )
        assertEquals(11_000L, track.totalDuration)
        val atVertex = track.sampleAtTime(10_000L)
        assertEquals(0.001, atVertex.longitude, 1e-6)
    }

    @Test
    fun `recorded speed reflects a faster segment`() {
        // Second leg covers the same ~111 m in a tenth of the time, so ~10x faster.
        val track = SimulatedTrack(
            listOf(p(0.0, 0.0), p(0.0, 0.001), p(0.0, 0.002)),
            listOf(0L, 10_000L, 11_000L),
        )
        val slow = track.sampleAtTime(5_000L).speed
        val fast = track.sampleAtTime(10_500L).speed
        assertTrue("expected the second leg faster, got slow=$slow fast=$fast", fast > slow * 5)
    }

    @Test
    fun `recorded time clamps past the end`() {
        val track = SimulatedTrack(
            listOf(p(0.0, 0.0), p(0.0, 0.002)),
            listOf(0L, 10_000L),
        )
        val end = track.sampleAtTime(99_000L)
        assertEquals(0.002, end.longitude, 1e-9)
    }
}
