package expo.modules.backgroundgeolocation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure paging-algorithm tests — no device. Fences are placed east of (0,0) along
 * the equator where 0.001° lon ≈ 111 m, so distance grows monotonically with lon.
 */
class GeofencePagerTest {

    private fun fence(id: String, lon: Double, radius: Float = 50f) =
        GeofenceRecord(identifier = id, latitude = 0.0, longitude = lon, radius = radius)

    private fun ids(records: List<GeofenceRecord>) = records.map { it.identifier }

    @Test
    fun `everything fits under the cap - monitor all, no proximity`() {
        val all = listOf(fence("a", 0.001), fence("b", 0.002), fence("c", 0.003))
        val plan = GeofencePager.plan(all, 0.0, 0.0, capacity = 5, previouslyMonitored = emptySet())
        assertEquals(listOf("a", "b", "c"), ids(plan.monitored))
        assertNull(plan.proximity)
        assertEquals(listOf("a", "b", "c"), ids(plan.turnedOn))
        assertTrue(plan.turnedOff.isEmpty())
    }

    @Test
    fun `capacity+1 is the fits boundary - still no proximity`() {
        val all = listOf(fence("a", 0.001), fence("b", 0.002), fence("c", 0.003))
        // capacity 2 -> fits threshold 3 -> all three fit.
        val plan = GeofencePager.plan(all, 0.0, 0.0, capacity = 2, previouslyMonitored = emptySet())
        assertEquals(3, plan.monitored.size)
        assertNull(plan.proximity)
    }

    @Test
    fun `over the cap - monitor nearest N and arm a proximity fence`() {
        val all = listOf(fence("far", 0.003), fence("near", 0.001), fence("mid", 0.002))
        val plan = GeofencePager.plan(all, 0.0, 0.0, capacity = 1, previouslyMonitored = emptySet())
        // Nearest only is monitored.
        assertEquals(listOf("near"), ids(plan.monitored))
        val proximity = plan.proximity!!
        assertEquals(0.0, proximity.latitude, 1e-9)
        assertEquals(0.0, proximity.longitude, 1e-9)
        // Edge of the nearest unmonitored fence ("mid" ~222 m, radius 50) ~= 172 m.
        assertEquals(172f, proximity.radius, 3f)
    }

    @Test
    fun `proximity radius is floored for a tight far cluster`() {
        // Nearest unmonitored sits ~122 m away with a 50 m radius -> edge ~72 m,
        // below the floor, so the radius clamps to MIN_PROXIMITY_RADIUS_M.
        val all = listOf(fence("a", 0.001), fence("b", 0.0011), fence("c", 0.0012))
        val plan = GeofencePager.plan(all, 0.0, 0.0, capacity = 1, previouslyMonitored = emptySet())
        assertEquals(GeofencePager.MIN_PROXIMITY_RADIUS_M, plan.proximity!!.radius, 0.01f)
    }

    @Test
    fun `planWithoutLocation monitors everything when it fits, no proximity`() {
        val all = listOf(fence("a", 0.001), fence("b", 0.002))
        val plan = GeofencePager.planWithoutLocation(all, capacity = 5, previouslyMonitored = emptySet())
        assertEquals(listOf("a", "b"), ids(plan.monitored))
        assertNull(plan.proximity)
    }

    @Test
    fun `planWithoutLocation takes a best-effort prefix when over the cap`() {
        val all = listOf(fence("a", 0.001), fence("b", 0.002), fence("c", 0.003), fence("d", 0.004))
        // capacity 1 -> prefix of capacity + 1 = 2, no proximity (cannot rank).
        val plan = GeofencePager.planWithoutLocation(
            all, capacity = 1, previouslyMonitored = setOf("d"),
        )
        assertEquals(listOf("a", "b"), ids(plan.monitored))
        assertNull(plan.proximity)
        assertEquals(listOf("d"), plan.turnedOff)
    }

    @Test
    fun `on-off split is computed against the previous monitored set`() {
        val all = listOf(fence("a", 0.001), fence("b", 0.002), fence("c", 0.003))
        val plan = GeofencePager.plan(
            all, 0.0, 0.0, capacity = 1,
            previouslyMonitored = setOf("a", "gone"),
        )
        // capacity 1 -> only "a" (nearest) monitored.
        assertEquals(listOf("a"), ids(plan.monitored))
        assertTrue(plan.turnedOn.isEmpty()) // "a" was already on
        assertEquals(listOf("gone"), plan.turnedOff)
    }
}
