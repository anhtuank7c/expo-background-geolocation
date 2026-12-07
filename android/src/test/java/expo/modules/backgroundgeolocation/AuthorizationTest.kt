package expo.modules.backgroundgeolocation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure tests for the authorization decision layer — no server. The Swift twin
 * [Authorization] must behave identically.
 */
class AuthorizationTest {

    // --- isExpired -----------------------------------------------------------

    @Test
    fun `unknown expiry (zero or negative) is never expired`() {
        assertFalse(Authorization.isExpired(expiresSeconds = 0, nowMillis = 10_000_000))
        assertFalse(Authorization.isExpired(expiresSeconds = -1, nowMillis = 10_000_000))
    }

    @Test
    fun `a token past its expiry is expired`() {
        // expires at t=1000s; now = 2_000_000ms (2000s) → expired.
        assertTrue(Authorization.isExpired(expiresSeconds = 1000, nowMillis = 2_000_000, skewMillis = 0))
    }

    @Test
    fun `the skew window expires a token slightly early`() {
        // expires at 1000s (1_000_000ms); now 940_000ms; 60s skew → due.
        assertTrue(Authorization.isExpired(expiresSeconds = 1000, nowMillis = 940_000, skewMillis = 60_000))
        // Without skew, not yet.
        assertFalse(Authorization.isExpired(expiresSeconds = 1000, nowMillis = 940_000, skewMillis = 0))
    }

    // --- headerValue ---------------------------------------------------------

    @Test
    fun `blank or JWT strategy maps to Bearer, else verbatim`() {
        assertEquals("Bearer abc", Authorization.headerValue("", "abc"))
        assertEquals("Bearer abc", Authorization.headerValue("JWT", "abc"))
        assertEquals("Bearer abc", Authorization.headerValue("jwt", "abc"))
        assertEquals("Token abc", Authorization.headerValue("Token", "abc"))
    }

    // --- refreshBody ---------------------------------------------------------

    @Test
    fun `refreshBody substitutes tokens in string values, nested too`() {
        val body = Authorization.refreshBody(
            mapOf(
                "grant" to "refresh_token",
                "token" to "{refreshToken}",
                "nested" to mapOf("a" to "{accessToken}"),
                "n" to 5,
            ),
            accessToken = "AAA",
            refreshToken = "RRR",
        )
        assertEquals("refresh_token", body["grant"])
        assertEquals("RRR", body["token"])
        assertEquals("AAA", (body["nested"] as Map<*, *>)["a"])
        assertEquals(5, body["n"]) // non-strings untouched
    }

    @Test
    fun `refreshBody substitutes a null token as empty string`() {
        val body = Authorization.refreshBody(mapOf("t" to "{refreshToken}"), accessToken = "A", refreshToken = null)
        assertEquals("", body["t"])
    }

    // --- extractTokens -------------------------------------------------------

    @Test
    fun `extractTokens reads common field names and absolute expiry`() {
        val t = Authorization.extractTokens(
            mapOf("access_token" to "new-a", "refresh_token" to "new-r", "expires_at" to 1700),
            nowMillis = 1_000_000,
        )
        assertEquals("new-a", t.accessToken)
        assertEquals("new-r", t.refreshToken)
        assertEquals(1700L, t.expires)
    }

    @Test
    fun `extractTokens resolves expires_in relative to now`() {
        val t = Authorization.extractTokens(
            mapOf("accessToken" to "a", "expires_in" to 3600),
            nowMillis = 1_000_000, // 1000s
        )
        assertEquals(1000L + 3600L, t.expires)
    }

    @Test
    fun `extractTokens returns nulls when nothing matches`() {
        val t = Authorization.extractTokens(mapOf("unrelated" to "x"), nowMillis = 0)
        assertNull(t.accessToken)
        assertNull(t.refreshToken)
        assertNull(t.expires)
    }
}
