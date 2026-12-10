package expo.modules.backgroundgeolocation

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Pure selection tests for [LocationProvider.choose]. The provider classes touch
 * platform APIs and need a device, but the decision of *which* provider to use is
 * a pure function of the requested value and whether Play Services is present —
 * so it is JVM-testable here, the layer to cover first.
 */
class LocationProviderTest {

    private val GMS = LocationProvider.Choice.GMS
    private val ANDROID = LocationProvider.Choice.ANDROID

    @Test
    fun `gms is forced regardless of availability`() {
        assertEquals(GMS, LocationProvider.choose("gms", gmsAvailable = true))
        // Explicit "gms" does not fall back — the caller asked for it specifically.
        assertEquals(GMS, LocationProvider.choose("gms", gmsAvailable = false))
    }

    @Test
    fun `android is forced regardless of availability`() {
        assertEquals(ANDROID, LocationProvider.choose("android", gmsAvailable = true))
        assertEquals(ANDROID, LocationProvider.choose("android", gmsAvailable = false))
    }

    @Test
    fun `auto prefers gms when available`() {
        assertEquals(GMS, LocationProvider.choose("auto", gmsAvailable = true))
    }

    @Test
    fun `auto falls back to framework when gms absent`() {
        assertEquals(ANDROID, LocationProvider.choose("auto", gmsAvailable = false))
    }

    @Test
    fun `unknown value is treated as auto`() {
        assertEquals(GMS, LocationProvider.choose("", gmsAvailable = true))
        assertEquals(ANDROID, LocationProvider.choose("nonsense", gmsAvailable = false))
    }

    @Test
    fun `value is case-insensitive`() {
        assertEquals(GMS, LocationProvider.choose("GMS", gmsAvailable = false))
        assertEquals(ANDROID, LocationProvider.choose("Android", gmsAvailable = true))
    }

    @Test
    fun `config default is auto`() {
        // The persisted default must resolve to GMS-when-available, matching the
        // expo-location/next default Fallback([Gms, Android]).
        assertEquals(GMS, LocationProvider.choose(Config().locationProvider, gmsAvailable = true))
        assertEquals(ANDROID, LocationProvider.choose(Config().locationProvider, gmsAvailable = false))
    }
}
