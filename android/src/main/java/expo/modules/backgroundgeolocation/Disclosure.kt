package expo.modules.backgroundgeolocation

/**
 * Pure helpers for the Android background-location prominent disclosure
 * (`backgroundPermissionRationale`). Kept free of platform APIs so the Play
 * keyword rules and token substitution — the parts worth getting exactly right —
 * unit-test on the JVM. The dialog that shows the result lives in the module.
 *
 * There is no iOS twin: the disclosure is an Android requirement (the system owns
 * the always-authorization prompt on iOS).
 */
object Disclosure {

    /**
     * Phrases Google Play accepts as indicating background use. The disclosure
     * must contain "location" plus at least one of these, or Play rejects it.
     * See docs/platform-compliance.md.
     */
    private val BACKGROUND_PHRASES = listOf(
        "background",
        "when the app is closed",
        "always in use",
        "when the app is not in use",
    )

    /**
     * Whether [message] satisfies Play's disclosure wording: it must name
     * "location" and signal background use. Case-insensitive.
     */
    fun isPlayCompliant(message: String): Boolean {
        val m = message.lowercase()
        return m.contains("location") && BACKGROUND_PHRASES.any { m.contains(it) }
    }

    /**
     * Substitute the disclosure tokens. [applicationName] is the app's display
     * label; [optionLabel] is the OS "allow all the time" label (API 30+), which
     * the host passes through from `PackageManager`. An empty token value is
     * substituted as-is (an empty string), never left as the literal token.
     */
    fun substitute(text: String, applicationName: String, optionLabel: String): String =
        text
            .replace("{applicationName}", applicationName)
            .replace("{backgroundPermissionOptionLabel}", optionLabel)
}
