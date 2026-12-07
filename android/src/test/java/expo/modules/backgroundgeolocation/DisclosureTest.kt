package expo.modules.backgroundgeolocation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure tests for the background-location disclosure rules. These encode Google
 * Play's wording requirements (docs/platform-compliance.md); if they change,
 * the rejection criteria changed.
 */
class DisclosureTest {

    @Test
    fun `a message with location and a background phrase is compliant`() {
        assertTrue(Disclosure.isPlayCompliant("We use your location in the background to track trips."))
        assertTrue(Disclosure.isPlayCompliant("Tracks your LOCATION when the app is closed."))
        assertTrue(Disclosure.isPlayCompliant("Uses location always in use for geofences."))
    }

    @Test
    fun `missing the word location is not compliant`() {
        assertFalse(Disclosure.isPlayCompliant("We track you in the background."))
    }

    @Test
    fun `missing a background phrase is not compliant`() {
        assertFalse(Disclosure.isPlayCompliant("We use your location to show nearby places."))
    }

    @Test
    fun `an empty message is not compliant`() {
        assertFalse(Disclosure.isPlayCompliant(""))
    }

    @Test
    fun `substitute replaces both tokens anywhere in the text`() {
        assertEquals(
            "Allow Acme to use location (Allow all the time)?",
            Disclosure.substitute(
                "Allow {applicationName} to use location ({backgroundPermissionOptionLabel})?",
                applicationName = "Acme",
                optionLabel = "Allow all the time",
            ),
        )
    }

    @Test
    fun `substitute leaves text without tokens unchanged`() {
        assertEquals("Plain message", Disclosure.substitute("Plain message", "Acme", "X"))
    }
}
