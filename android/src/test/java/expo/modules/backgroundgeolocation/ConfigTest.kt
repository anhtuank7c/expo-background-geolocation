package expo.modules.backgroundgeolocation

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure-config tests. `shouldPersist` is the persistMode gate shared with the
 * Swift twin; it touches no platform APIs, so it is JVM-testable here.
 */
class ConfigTest {

    private val location: String? = null
    private val motionchange = "motionchange"
    private val geofence = "geofence"

    @Test
    fun `persistMode ALL persists everything`() {
        val c = Config(persistMode = 2)
        assertTrue(c.shouldPersist(location))
        assertTrue(c.shouldPersist(motionchange))
        assertTrue(c.shouldPersist(geofence))
    }

    @Test
    fun `persistMode LOCATION persists all but geofence rows`() {
        val c = Config(persistMode = 1)
        assertTrue(c.shouldPersist(location))
        assertTrue(c.shouldPersist(motionchange))
        assertFalse(c.shouldPersist(geofence))
    }

    @Test
    fun `persistMode GEOFENCE persists only geofence rows`() {
        val c = Config(persistMode = 0)
        assertFalse(c.shouldPersist(location))
        assertFalse(c.shouldPersist(motionchange))
        assertTrue(c.shouldPersist(geofence))
    }

    @Test
    fun `persistMode NONE persists nothing`() {
        val c = Config(persistMode = -1)
        assertFalse(c.shouldPersist(location))
        assertFalse(c.shouldPersist(geofence))
    }

    @Test
    fun `default config persists everything`() {
        val c = Config()
        assertTrue(c.shouldPersist(location))
        assertTrue(c.shouldPersist(geofence))
    }
}
