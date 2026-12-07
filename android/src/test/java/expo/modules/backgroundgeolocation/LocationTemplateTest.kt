package expo.modules.backgroundgeolocation

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Pure `{token}` substitution tests — no device, no server, no org.json (which
 * is an unmocked stub in unit tests). The Swift twin [LocationTemplate] must
 * behave identically. Assertions are on the substituted string directly.
 */
class LocationTemplateTest {

    private val data: Map<String, Any?> = mapOf(
        "uuid" to "abc-123",
        "timestamp" to "2026-12-07T00:00:00.000Z",
        "isMoving" to true,
        "odometer" to 1234.5,
        "coords" to mapOf(
            "latitude" to 1.5,
            "longitude" to 2.25,
            "speed" to 3.0,
        ),
        "activity" to mapOf("type" to "walking", "confidence" to 90),
    )

    @Test
    fun `substitutes dotted paths, numbers bare and strings quoted`() {
        assertEquals(
            """{"lat":1.5,"lng":2.25,"id":"abc-123"}""",
            LocationTemplate.apply("""{"lat":{coords.latitude},"lng":{coords.longitude},"id":{uuid}}""", data),
        )
    }

    @Test
    fun `booleans and nested activity resolve`() {
        assertEquals(
            """{"moving":true,"act":"walking","conf":90}""",
            LocationTemplate.apply("""{"moving":{isMoving},"act":{activity.type},"conf":{activity.confidence}}""", data),
        )
    }

    @Test
    fun `an unknown token becomes JSON null`() {
        assertEquals(
            """{"x":null,"y":null}""",
            LocationTemplate.apply("""{"x":{coords.nope},"y":{missing}}""", data),
        )
    }

    @Test
    fun `a path through a scalar does not crash and yields null`() {
        // uuid is a string, so uuid.foo cannot resolve.
        assertEquals("""{"v":null}""", LocationTemplate.apply("""{"v":{uuid.foo}}""", data))
    }

    @Test
    fun `text outside tokens is preserved verbatim`() {
        assertEquals(
            """prefix "abc-123" suffix""",
            LocationTemplate.apply("""prefix {uuid} suffix""", data),
        )
    }

    @Test
    fun `no tokens returns the template unchanged`() {
        val tmpl = """{"static":"value"}"""
        assertEquals(tmpl, LocationTemplate.apply(tmpl, data))
    }

    @Test
    fun `a string value with quotes is escaped`() {
        val out = LocationTemplate.apply("""{"n":{name}}""", mapOf("name" to """a "b" \c"""))
        assertEquals("""{"n":"a \"b\" \\c"}""", out)
    }
}
