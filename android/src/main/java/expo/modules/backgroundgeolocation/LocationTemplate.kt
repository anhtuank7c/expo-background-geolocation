package expo.modules.backgroundgeolocation

/**
 * The `{token}` substitution engine behind `locationTemplate` / `geofenceTemplate`.
 *
 * Pure and platform-free, so it unit-tests on the JVM — the valuable, fiddly part
 * (token resolution, JSON literal encoding) is covered without a device or a
 * server. The twin is `LocationTemplate.swift`; keep them behaving identically.
 *
 * A token is `{dotted.path}`, resolved against the location map produced by
 * [Serialization.locationToMap] (e.g. `{coords.latitude}`, `{activity.type}`,
 * `{timestamp}`, `{uuid}`). Each token is replaced by the JSON literal of the
 * value it resolves to; an unknown path becomes `null`. The template author is
 * responsible for the surrounding JSON punctuation — the substituted string is
 * expected to parse as JSON (the caller falls back to the canonical shape if it
 * does not).
 */
object LocationTemplate {

    private val TOKEN = Regex("""\{([A-Za-z0-9_.]+)}""")

    /** Substitute every `{token}` in [template] from [data]. */
    fun apply(template: String, data: Map<String, Any?>): String =
        TOKEN.replace(template) { match -> jsonLiteral(resolve(data, match.groupValues[1])) }

    /** Walk a dotted path into the nested map; null if any step is missing. */
    private fun resolve(data: Map<String, Any?>, path: String): Any? {
        var current: Any? = data
        for (part in path.split('.')) {
            current = (current as? Map<*, *>)?.get(part) ?: return null
        }
        return current
    }

    /**
     * The value as a JSON literal fragment (number/bool bare, string quoted).
     * Encoded by hand rather than via `org.json`, so the engine stays free of
     * Android stubs and unit-tests on the plain JVM.
     */
    private fun jsonLiteral(value: Any?): String = when (value) {
        null -> "null"
        is Boolean -> value.toString()
        is Number -> value.toString()
        is Map<*, *> -> value.entries.joinToString(",", "{", "}") {
            "${quote(it.key.toString())}:${jsonLiteral(it.value)}"
        }
        is List<*> -> value.joinToString(",", "[", "]") { jsonLiteral(it) }
        else -> quote(value.toString())
    }

    private fun quote(s: String): String = buildString {
        append('"')
        for (c in s) when (c) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else -> if (c < ' ') append("\\u%04x".format(c.code)) else append(c)
        }
        append('"')
    }
}
