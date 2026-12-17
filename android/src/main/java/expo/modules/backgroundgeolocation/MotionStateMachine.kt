package expo.modules.backgroundgeolocation

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The motion state machine — the part that makes background tracking cheap.
 *
 * ## The idea
 *
 * Continuous GPS costs roughly 10–25% of a phone battery per hour. A device
 * that is parked, indoors or asleep does not need any of it. So we run two
 * states and spend hardware only in one of them:
 *
 * ```
 *                      stationary-geofence EXIT
 *                    ┌───────────────────────────┐
 *                    │     (or activity != STILL │
 *                    │      above confidence)    │
 *                    ▼                           │
 *   ┌────────────┐            ┌──────────────────┴──┐
 *   │  MOVING    │            │     STATIONARY      │
 *   │ GPS on,    │───────────▶│ GPS off,            │
 *   │ distance-  │  speed <   │ one geofence        │
 *   │ filtered   │  threshold │ around last fix     │
 *   └────────────┘  for       └─────────────────────┘
 *                   stopTimeout
 * ```
 *
 * In STATIONARY the only thing running is a single OS-level geofence, which is
 * serviced by the same hardware the OS already polls for its own purposes. The
 * marginal battery cost is effectively zero.
 *
 * ## Why this is the hard part
 *
 * The *code* here is simple. What is not simple is the tuning: too eager a stop
 * detection and you miss the start of a trip; too lazy and you burn battery
 * parked in a driveway. The defaults below are reasonable starting points, not
 * truth. Expect to iterate against real traces from real devices — that
 * empirical work, not this file, is what separates a toy from a product.
 *
 * ## Testability
 *
 * This class touches no Android APIs. It consumes observations and emits
 * [Effect]s for the caller to carry out, so the whole machine can be unit
 * tested on the JVM with a fake clock.
 */
class MotionStateMachine(
    private var config: Config,
    private val clock: () -> Long = System::currentTimeMillis,
) {

    enum class State { STOPPED, MOVING, STATIONARY }

    /** Side effects the host (service / controller) must perform. */
    sealed interface Effect {
        /** Begin continuous location updates with this effective filter. */
        data class StartLocationUpdates(val distanceFilter: Float, val intervalMs: Long) : Effect
        data object StopLocationUpdates : Effect
        /** Replace the stationary geofence. */
        data class SetStationaryGeofence(
            val latitude: Double,
            val longitude: Double,
            val radius: Float,
        ) : Effect
        data object ClearStationaryGeofence : Effect
        /** Emit a motionchange event to JS with this fix. */
        data class EmitMotionChange(val isMoving: Boolean, val fix: Fix) : Effect
        /** Persist + (maybe) upload this fix. */
        data class RecordLocation(val fix: Fix, val isMoving: Boolean) : Effect
        data class Log(val message: String) : Effect
        /**
         * The machine ended its own session (stopOnStationary / stopAfterElapsed
         * Minutes). The host must tear the session down as if `stop()` were called;
         * the machine is already in STOPPED when this is emitted.
         */
        data object RequestStop : Effect
    }

    /** A location observation, platform-agnostic. */
    data class Fix(
        val timestamp: Long,
        val latitude: Double,
        val longitude: Double,
        val accuracy: Float,
        val speed: Float?,
        val altitude: Double? = null,
        val heading: Float? = null,
        /**
         * True when this fix came from a route replay rather than real hardware
         * (see [RouteSimulator]). The machine ignores it; it only rides through to
         * the persisted record so simulated data is distinguishable. Kept in the
         * Swift twin for parity.
         */
        val mock: Boolean = false,
    )

    var state: State = State.STOPPED
        private set

    var odometer: Float = 0f
        private set

    private var lastFix: Fix? = null

    /** When the device first dropped below the speed threshold. */
    private var slowSince: Long? = null

    /** When a stationary-exit was observed, for stopDetectionDelay. */
    private var exitSeenAt: Long? = null

    /**
     * isMoving=false: start() has asked to settle into STATIONARY as soon as the
     * first usable fix arrives (we need a fix to place the geofence), instead of
     * streaming until stopTimeout. Consumed once.
     */
    private var pendingInitialStationary = false

    /**
     * motionTriggerDelay: when an automatic wake trigger is being held, the time
     * it was first seen. [onTick] confirms the move once the debounce elapses; a
     * confident "still" activity cancels it. Null when nothing is held.
     */
    private var moveTriggerSince: Long? = null

    /**
     * When the current tracking session began, for stopAfterElapsedMinutes.
     * In-memory only: a process relaunch restarts it (we do not persist the
     * original session start), so the elapsed clock resets on relaunch.
     */
    private var startedAt: Long? = null

    private var lastActivity: String = "unknown"

    /**
     * iOS 17+ only: when the platform owns pause/resume (`liveUpdates`), the
     * machine demotes to policy — it stops running the software stop-timer and
     * lets [onPlatformStationary] be the sole moving↔stationary trigger, because
     * the OS has sensor data we do not. **Android never sets this**
     * (FusedLocationProvider has no equivalent signal); it exists only so the
     * two machines stay line-for-line twins. See [setPlatformManagesMotion].
     */
    private var platformManagesMotion = false

    fun updateConfig(config: Config) {
        this.config = config
    }

    fun restore(state: State, odometer: Float) {
        this.state = state
        this.odometer = odometer
        // We don't persist the original session start, so measure the elapsed
        // timeout from this relaunch when restoring into an active session.
        startedAt = if (state != State.STOPPED) clock() else null
    }

    // -----------------------------------------------------------------------
    // Transitions
    // -----------------------------------------------------------------------

    fun start(): List<Effect> {
        if (state != State.STOPPED) return emptyList()
        // Begin in MOVING: we have no idea where the device is yet, and a
        // stationary geofence cannot be placed without a fix. With isMoving=true
        // (default) the first stop-detection cycle settles it within stopTimeout;
        // with isMoving=false we instead arm the geofence on the first fix (see
        // onLocation). Not on the platform-managed tier, where the OS owns
        // pause/resume — Android always evaluates to just !isMoving.
        state = State.MOVING
        slowSince = null
        moveTriggerSince = null
        startedAt = clock()
        pendingInitialStationary = !config.isMoving && !platformManagesMotion
        val log = if (pendingInitialStationary) {
            "start → MOVING (awaiting first fix to arm stationary)"
        } else {
            "start → MOVING (awaiting first fix)"
        }
        return listOf(
            Effect.Log(log),
            Effect.StartLocationUpdates(effectiveDistanceFilter(null), config.locationIntervalMs),
        )
    }

    /**
     * Re-arm hardware for an already-active session after a process relaunch
     * (reboot with startOnBoot, or a START_STICKY service restart). [restore]
     * only re-establishes in-memory state; it does not touch hardware, so
     * without this the location engine and stationary geofence stay dark after a
     * kill and the session silently dies. Distinct from [start], which begins a
     * fresh session and is deliberately a no-op unless STOPPED.
     *
     * [anchor] is the newest known fix, needed to replace the stationary
     * geofence because the machine does not persist its own lastFix across a
     * relaunch; callers pass the last persisted location. It is unused in MOVING.
     * Returns empty for STOPPED.
     */
    fun resume(anchor: Fix? = null): List<Effect> = when (state) {
        State.STOPPED -> emptyList()

        State.MOVING -> {
            if (anchor != null) lastFix = anchor
            listOf(
                Effect.Log("resume → MOVING (re-arming location)"),
                Effect.StartLocationUpdates(effectiveDistanceFilter(null), config.locationIntervalMs),
            )
        }

        State.STATIONARY ->
            if (anchor == null) {
                // No fix to centre the geofence on. Leaving it unarmed is safer
                // than guessing; the next foreground start or fix re-arms it.
                listOf(Effect.Log("resume → STATIONARY but no anchor fix; geofence not re-armed"))
            } else {
                lastFix = anchor
                listOf(
                    Effect.Log("resume → STATIONARY (re-arming stationary geofence)"),
                    Effect.SetStationaryGeofence(
                        anchor.latitude, anchor.longitude, config.stationaryRadius
                    ),
                )
            }
    }

    fun stop(): List<Effect> {
        if (state == State.STOPPED) return emptyList()
        state = State.STOPPED
        slowSince = null
        exitSeenAt = null
        moveTriggerSince = null
        pendingInitialStationary = false
        startedAt = null
        return listOf(
            Effect.Log("stop → STOPPED"),
            Effect.StopLocationUpdates,
            Effect.ClearStationaryGeofence,
        )
    }

    /** Manual override from `changePace()`. Skips stop detection. */
    fun changePace(isMoving: Boolean): List<Effect> {
        if (state == State.STOPPED) return emptyList()
        return if (isMoving) toMoving("changePace(true)") else toStationary("changePace(false)")
    }

    // -----------------------------------------------------------------------
    // Observations
    // -----------------------------------------------------------------------

    /**
     * A new location arrived while MOVING. Decides whether to record it and
     * whether the device has stopped.
     */
    fun onLocation(fix: Fix): List<Effect> {
        val effects = mutableListOf<Effect>()

        // Accuracy gate. A 500m fix is worse than no fix: it corrupts the
        // odometer and can false-trigger stop detection.
        if (config.locationAccuracyFilter > 0 && fix.accuracy > config.locationAccuracyFilter) {
            return listOf(
                Effect.Log("discarded fix: accuracy ${fix.accuracy}m > ${config.locationAccuracyFilter}m")
            )
        }

        val previous = lastFix
        accumulateOdometer(fix)
        lastFix = fix

        if (state == State.STOPPED) return effects

        // Suppress a fix identical to the previous position unless explicitly
        // allowed. Stop detection below still runs on it.
        val identical = !config.allowIdenticalLocations && previous != null &&
            previous.latitude == fix.latitude && previous.longitude == fix.longitude
        if (!identical) effects += Effect.RecordLocation(fix, state == State.MOVING)

        if (state == State.STATIONARY) {
            // A fix while stationary means something woke us — treat it as a
            // candidate exit and re-evaluate.
            return effects + evaluateExit(fix)
        }

        // isMoving=false: the first usable fix arms the stationary geofence
        // directly, rather than streaming until the stop timer elapses.
        if (pendingInitialStationary) {
            pendingInitialStationary = false
            return effects + toStationary("isMoving=false: initial stationary")
        }

        if (config.disableStopDetection) return effects

        // On the platform-managed tier the OS decides when we have stopped
        // (onPlatformStationary); running the software stop-timer too would race
        // it. Still record + odometer above. Never taken on Android.
        if (platformManagesMotion) return effects

        // Stop detection. Prefer reported speed; fall back to displacement over
        // elapsed time when the platform gives us none (common indoors).
        val speed = fix.speed ?: inferredSpeed(fix)
        val now = fix.timestamp

        if (speed < config.stopSpeedThreshold) {
            val since = slowSince ?: now.also { slowSince = it }
            val slowForMs = now - since
            val timeoutMs = (config.stopTimeout * 60_000f).toLong()
            if (slowForMs >= timeoutMs) {
                effects += toStationary(
                    "speed ${"%.2f".format(speed)}m/s below threshold for ${slowForMs / 1000}s"
                )
            }
        } else {
            if (slowSince != null) effects += Effect.Log("movement resumed; stop timer reset")
            slowSince = null
            // Re-arm updates when the elastic filter should change materially.
            val next = effectiveDistanceFilter(speed)
            if (next != currentDistanceFilter) {
                currentDistanceFilter = next
                effects += Effect.StartLocationUpdates(next, config.locationIntervalMs)
            }
        }

        return effects
    }

    /** The stationary geofence reported an exit. */
    fun onStationaryExit(fix: Fix?): List<Effect> {
        if (state != State.STATIONARY) return emptyList()
        exitSeenAt = clock()
        return listOf(Effect.Log("stationary geofence exit")) + (fix?.let { evaluateExit(it) }
            ?: armMotionTrigger("stationary exit (no fix yet)"))
    }

    /** Activity recognition reported a transition. */
    fun onActivityChange(type: String, confidence: Int): List<Effect> {
        lastActivity = type
        if (config.disableMotionActivityUpdates) return emptyList()
        if (confidence < config.minimumActivityConfidence) return emptyList()
        if (state != State.STATIONARY) return emptyList()
        // A confident "still"/"unknown" cancels a motionTriggerDelay still being
        // held — the motion that armed it did not persist.
        if (moveTriggerSince != null && (type == "still" || type == "unknown")) {
            moveTriggerSince = null
            return listOf(Effect.Log("motion trigger cancelled ($type)"))
        }
        if (type == "still" || type == "unknown") return emptyList()
        // Only the configured activities may wake us, when the list is set.
        if (config.triggerActivities.isNotEmpty() && type !in config.triggerActivities) {
            return emptyList()
        }
        // Moving activity while stationary: wake up without waiting for the
        // geofence, which can lag by minutes (subject to motionTriggerDelay).
        return armMotionTrigger("activity=$type confidence=$confidence")
    }

    /**
     * Periodic tick, driven by the host. Exists so stopDetectionDelay and
     * stopTimeout can fire even when no new fixes arrive — which is exactly
     * what happens when a device goes still indoors and GPS stops reporting.
     */
    fun onTick(): List<Effect> {
        if (state == State.STOPPED) return emptyList()
        // Session timeout is checked in any active state (it must fire while
        // stationary too, not only while moving).
        stopAfterElapsedCheck()?.let { return it }
        // motionTriggerDelay: confirm a held wake trigger once the debounce has
        // elapsed. Serviced here, so the effective resolution is the host's tick
        // interval. Never held unless motionTriggerDelay > 0.
        moveTriggerSince?.let { since ->
            if (state == State.STATIONARY && clock() - since >= config.motionTriggerDelay) {
                return toMoving("motion trigger delay elapsed")
            }
        }
        if (state != State.MOVING || config.disableStopDetection || platformManagesMotion) {
            return emptyList()
        }
        val since = slowSince ?: return emptyList()
        val timeoutMs = (config.stopTimeout * 60_000f).toLong()
        return if (clock() - since >= timeoutMs) {
            toStationary("stop timer elapsed with no further movement")
        } else emptyList()
    }

    /**
     * The platform told us whether the device is stationary.
     *
     * **Android never calls this.** FusedLocationProvider gives no "the OS is
     * confident you have stopped" signal, so Android stop detection stays with
     * [onLocation] / [onTick]. The input exists on this machine only so the two
     * stay line-for-line twins (see the class KDoc): on iOS 17+,
     * `CLLocationUpdate.liveUpdates` pauses itself when the device stops and
     * resumes on its own, and that tier calls this input in place of the
     * software [stopTimeout] countdown — the OS has motion-sensor data we do
     * not. If a future Android API offers the same confirmation, wire it here.
     *
     * Idempotent: a confirmation matching the current state is a no-op.
     */
    fun onPlatformStationary(isStationary: Boolean): List<Effect> {
        if (state == State.STOPPED) return emptyList()
        return if (isStationary) {
            toStationary("platform reported stationary")
        } else {
            toMoving("platform reported moving")
        }
    }

    // -----------------------------------------------------------------------
    // Internals
    // -----------------------------------------------------------------------

    private var currentDistanceFilter: Float = 0f

    private fun evaluateExit(fix: Fix): List<Effect> {
        val delayMs = (config.stopDetectionDelay * 60_000f).toLong()
        if (delayMs > 0) {
            val seenAt = exitSeenAt ?: clock().also { exitSeenAt = it }
            if (clock() - seenAt < delayMs) {
                return listOf(Effect.Log("exit held for stopDetectionDelay"))
            }
        }
        return armMotionTrigger("confirmed exit")
    }

    /**
     * Engage MOVING from an *automatic* wake trigger (geofence exit, activity),
     * honoring motionTriggerDelay. With a delay set, hold in STATIONARY and let
     * [onTick] confirm after the debounce, so a brief false trigger (a few steps
     * to the window and back) does not spin GPS up; a confident "still" cancels
     * it. Manual [changePace] and the authoritative [onPlatformStationary] bypass
     * this and move immediately.
     */
    private fun armMotionTrigger(reason: String): List<Effect> {
        if (config.motionTriggerDelay <= 0 || state != State.STATIONARY) return toMoving(reason)
        if (moveTriggerSince == null) moveTriggerSince = clock()
        return listOf(
            Effect.Log("motion trigger armed ($reason); holding ${config.motionTriggerDelay}ms")
        )
    }

    private fun toMoving(reason: String): List<Effect> {
        if (state == State.MOVING) return emptyList()
        state = State.MOVING
        slowSince = null
        exitSeenAt = null
        moveTriggerSince = null
        pendingInitialStationary = false
        currentDistanceFilter = effectiveDistanceFilter(lastFix?.speed)
        return buildList {
            add(Effect.Log("→ MOVING ($reason)"))
            add(Effect.ClearStationaryGeofence)
            add(Effect.StartLocationUpdates(currentDistanceFilter, config.locationIntervalMs))
            lastFix?.let { add(Effect.EmitMotionChange(true, it)) }
        }
    }

    /**
     * stopAfterElapsedMinutes: end the whole session once the configured minutes
     * have passed since it started. Returns the stop effects when due, else null.
     */
    private fun stopAfterElapsedCheck(): List<Effect>? {
        if (config.stopAfterElapsedMinutes <= 0) return null
        val since = startedAt ?: return null
        val limitMs = config.stopAfterElapsedMinutes * 60_000L
        return if (clock() - since >= limitMs) endSession("stopAfterElapsedMinutes") else null
    }

    /**
     * End the session from within the machine (stopOnStationary / stopAfterElapsed
     * Minutes). Transitions to STOPPED and asks the host to tear down via
     * [Effect.RequestStop]; [stop] stays the host-initiated path.
     */
    private fun endSession(reason: String): List<Effect> {
        val anchor = lastFix
        state = State.STOPPED
        slowSince = null
        exitSeenAt = null
        moveTriggerSince = null
        pendingInitialStationary = false
        startedAt = null
        return buildList {
            add(Effect.Log("→ STOPPED ($reason)"))
            add(Effect.StopLocationUpdates)
            add(Effect.ClearStationaryGeofence)
            anchor?.let { add(Effect.EmitMotionChange(false, it)) }
            add(Effect.RequestStop)
        }
    }

    private fun toStationary(reason: String): List<Effect> {
        if (state == State.STATIONARY) return emptyList()
        val anchor = lastFix ?: return listOf(
            Effect.Log("cannot go stationary without a fix; staying MOVING")
        )
        // stopOnStationary: parking ends the session instead of arming a geofence.
        if (config.stopOnStationary) return endSession("stopOnStationary: $reason")
        state = State.STATIONARY
        slowSince = null
        exitSeenAt = null
        moveTriggerSince = null
        return listOf(
            Effect.Log("→ STATIONARY ($reason)"),
            Effect.StopLocationUpdates,
            Effect.SetStationaryGeofence(
                anchor.latitude, anchor.longitude, config.stationaryRadius
            ),
            Effect.EmitMotionChange(false, anchor),
        )
    }

    /**
     * Scale distanceFilter by speed, so sampling is proportional to distance
     * travelled rather than to time.
     *
     * Walking at 1.4 m/s with a 10m filter gives a fix every ~7s. Driving at
     * 28 m/s (100 km/h) with the same filter gives one every ~0.4s — far more
     * than anyone needs, and it dominates battery. Scaling by speed and
     * snapping to a multiple of the base filter keeps the *spatial* resolution
     * roughly constant per unit of time instead.
     *
     * The curve is deliberately gentle and capped; `elasticityMultiplier = 0`
     * turns it off entirely.
     */
    fun effectiveDistanceFilter(speed: Float?): Float {
        val base = config.distanceFilter
        val multiplier = config.elasticityMultiplier
        if (base <= 0f || multiplier <= 0f) return base
        val s = speed ?: return base
        if (s <= REFERENCE_SPEED) return base
        // Each REFERENCE_SPEED above walking pace adds one base-filter step.
        val steps = ((s / REFERENCE_SPEED) * multiplier).roundToInt()
        val scaled = base * max(1, steps)
        return min(scaled, base * MAX_ELASTICITY_STEPS)
    }

    private fun inferredSpeed(fix: Fix): Float {
        val previous = lastFix ?: return 0f
        val elapsedSeconds = (fix.timestamp - previous.timestamp) / 1000f
        if (elapsedSeconds <= 0f) return 0f
        val metres = distanceMetres(
            previous.latitude, previous.longitude, fix.latitude, fix.longitude
        )
        return metres / elapsedSeconds
    }

    private fun accumulateOdometer(fix: Fix) {
        val previous = lastFix ?: return
        // Odometer-specific accuracy gate: a fix too coarse for distance maths is
        // skipped here even when it passed locationAccuracyFilter for recording.
        if (config.desiredOdometerAccuracy > 0f && fix.accuracy > config.desiredOdometerAccuracy) return
        val metres = distanceMetres(
            previous.latitude, previous.longitude, fix.latitude, fix.longitude
        )
        // Ignore jumps smaller than the combined accuracy of the two fixes:
        // that is jitter, not travel, and it is how odometers drift to the moon
        // while a phone sits on a desk.
        val noiseFloor = (previous.accuracy + fix.accuracy) / 2f
        if (metres <= noiseFloor) return
        // Upper bound: reject a segment whose implied speed is physically
        // impossible. A stale/cached fix — often with *good* accuracy, so the
        // noise floor above misses it — teleports the position and would otherwise
        // inflate the odometer. Device-verified bug (2026-12-06): 0 -> ~22 km in
        // ~84 s right after start(), reported speed 0. Keep identical in the Swift twin.
        if (config.speedJumpFilter > 0f) {
            val elapsedSeconds = (fix.timestamp - previous.timestamp) / 1000f
            if (elapsedSeconds > 0f && metres / elapsedSeconds > config.speedJumpFilter) return
        }
        odometer += metres
    }

    /**
     * Great-circle distance in metres (Haversine). Pure maths on purpose: it
     * keeps this class free of platform location APIs, so the odometer and
     * speed logic unit-test on the JVM, and makes the two state-machine twins
     * compute distance *identically* (the Kotlin side used Android's helper and
     * the Swift side `CLLocation`, which drifted). Spherical, so it differs from
     * an ellipsoidal (WGS84) result by well under 1% — negligible beside GPS noise.
     */
    private fun distanceMetres(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Float {
        val dLat = (lat2 - lat1) * PI / 180.0
        val dLon = (lon2 - lon1) * PI / 180.0
        val sinLat = sin(dLat / 2)
        val sinLon = sin(dLon / 2)
        val a = sinLat * sinLat +
            cos(lat1 * PI / 180.0) * cos(lat2 * PI / 180.0) * sinLon * sinLon
        val c = 2 * atan2(sqrt(a), sqrt(1 - a))
        return (EARTH_RADIUS_M * c).toFloat()
    }

    fun setOdometer(value: Float) {
        odometer = value
    }

    /** See [platformManagesMotion]. The Android caller never sets this true. */
    fun setPlatformManagesMotion(enabled: Boolean) {
        platformManagesMotion = enabled
    }

    private companion object {
        /** ~5 m/s ≈ 18 km/h: brisk cycling. Below this, no elasticity. */
        const val REFERENCE_SPEED = 5f
        /** Never stretch the filter beyond 20× the configured value. */
        const val MAX_ELASTICITY_STEPS = 20
        /** Mean Earth radius, for the Haversine distance. */
        const val EARTH_RADIUS_M = 6_371_000.0
    }
}
