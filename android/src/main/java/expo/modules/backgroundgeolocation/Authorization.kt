package expo.modules.backgroundgeolocation

/**
 * The pure decision layer behind the `authorization` config (JWT + auto-refresh).
 *
 * Platform-free on purpose — the parts worth getting exactly right (the expiry
 * decision, the header scheme, refresh-body substitution and pulling new tokens
 * out of a refresh response) unit-test on the JVM without a server. The twin is
 * `Authorization.swift`; keep them behaving identically. The HTTP refresh call
 * that uses these pieces lives in the sync layer (`SyncWorker` / `SyncService`).
 *
 * This operates on plain maps rather than JSON strings so it stays testable:
 * `org.json` is an unmocked stub in unit tests, so the caller does the parsing.
 */
object Authorization {

    /** New credential material parsed from a refresh response. */
    data class Tokens(val accessToken: String?, val refreshToken: String?, val expires: Long?)

    /**
     * Whether the access token is expired (or within [skewMillis] of it, so a
     * refresh happens just before the server would reject). [expiresSeconds] is a
     * Unix timestamp in seconds; `<= 0` means "unknown", which is never treated
     * as expired — an app with a long-lived or server-managed token should not be
     * forced to refresh.
     */
    fun isExpired(expiresSeconds: Long, nowMillis: Long, skewMillis: Long = 60_000): Boolean {
        if (expiresSeconds <= 0) return false
        return nowMillis + skewMillis >= expiresSeconds * 1000
    }

    /**
     * The `Authorization` header value. [strategy] is the scheme; blank or "JWT"
     * both map to "Bearer" (JWT tokens are carried with the Bearer scheme), any
     * other value is used verbatim as the scheme.
     */
    fun headerValue(strategy: String, accessToken: String): String {
        val scheme = if (strategy.isBlank() || strategy.equals("JWT", ignoreCase = true)) {
            "Bearer"
        } else {
            strategy
        }
        return "$scheme $accessToken"
    }

    /**
     * The refresh request body: [payload] with `{accessToken}` / `{refreshToken}`
     * substituted in any string value (nested maps/lists are walked too). A null
     * token substitutes an empty string.
     */
    fun refreshBody(
        payload: Map<String, Any?>,
        accessToken: String?,
        refreshToken: String?,
    ): Map<String, Any?> = payload.mapValues { (_, v) -> substitute(v, accessToken, refreshToken) }

    private fun substitute(value: Any?, accessToken: String?, refreshToken: String?): Any? =
        when (value) {
            is String -> value
                .replace("{accessToken}", accessToken ?: "")
                .replace("{refreshToken}", refreshToken ?: "")
            is Map<*, *> -> value.entries.associate {
                it.key.toString() to substitute(it.value, accessToken, refreshToken)
            }
            is List<*> -> value.map { substitute(it, accessToken, refreshToken) }
            else -> value
        }

    /**
     * Pull new tokens out of a parsed refresh response, trying the field names
     * servers commonly use. `expires_in` (seconds-from-now) is resolved against
     * [nowMillis]; absolute `expires` / `expires_at` / `exp` win when present.
     */
    fun extractTokens(response: Map<String, Any?>, nowMillis: Long): Tokens {
        val access = firstString(response, "access_token", "accessToken", "token")
        val refresh = firstString(response, "refresh_token", "refreshToken")
        val expires = firstLong(response, "expires", "expires_at", "exp")
            ?: firstLong(response, "expires_in")?.let { nowMillis / 1000 + it }
        return Tokens(access, refresh, expires)
    }

    private fun firstString(map: Map<String, Any?>, vararg keys: String): String? {
        for (key in keys) (map[key] as? String)?.let { if (it.isNotBlank()) return it }
        return null
    }

    private fun firstLong(map: Map<String, Any?>, vararg keys: String): Long? {
        for (key in keys) (map[key] as? Number)?.let { return it.toLong() }
        return null
    }
}
