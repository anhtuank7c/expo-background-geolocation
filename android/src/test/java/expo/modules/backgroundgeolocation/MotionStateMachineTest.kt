package expo.modules.backgroundgeolocation

import expo.modules.backgroundgeolocation.MotionStateMachine.Effect
import expo.modules.backgroundgeolocation.MotionStateMachine.State
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Unit tests for the pure decision layer. These are the cheapest place to catch
 * the bugs that otherwise cost a car and an afternoon, and they are the first
 * thing to add when the machine changes (see the class KDoc and CLAUDE.md).
 *
 * The Swift twin [MotionStateMachine] must behave identically; when a scenario
 * here changes, mirror it there.
 */
class MotionStateMachineTest {

    private var now: Long = 0L

    private fun machine(config: Config = Config()) =
        MotionStateMachine(config, clock = { now })

    private fun fix(
        lat: Double = 10.0,
        lon: Double = 20.0,
        accuracy: Float = 5f,
        speed: Float? = 0f,
        at: Long = now,
    ) = MotionStateMachine.Fix(
        timestamp = at,
        latitude = lat,
        longitude = lon,
        accuracy = accuracy,
        speed = speed,
    )

    // --- Baseline transitions -------------------------------------------------

    @Test
    fun `start enters MOVING and begins updates`() {
        val m = machine()
        val effects = m.start()
        assertEquals(State.MOVING, m.state)
        assertTrue(effects.any { it is Effect.StartLocationUpdates })
    }

    // --- resume (process relaunch) -------------------------------------------

    @Test
    fun `resume in STOPPED is a no-op`() {
        val m = machine()
        m.restore(State.STOPPED, odometer = 0f)
        assertTrue(m.resume().isEmpty())
        assertEquals(State.STOPPED, m.state)
    }

    @Test
    fun `resume re-arms location in restored MOVING where start would no-op`() {
        val m = machine()
        m.restore(State.MOVING, odometer = 1234f)
        // start() guards on STOPPED, so after a relaunch it does nothing (the bug
        // boot/sticky-restart resume works around)...
        assertTrue(m.start().isEmpty())
        // ...but resume() re-arms the location hardware for the restored state.
        val effects = m.resume()
        assertEquals(State.MOVING, m.state)
        assertTrue(effects.any { it is Effect.StartLocationUpdates })
    }

    @Test
    fun `resume in STATIONARY with an anchor re-arms the stationary geofence`() {
        val m = machine()
        m.restore(State.STATIONARY, odometer = 0f)
        val effects = m.resume(fix(lat = 1.5, lon = 2.5))
        assertEquals(State.STATIONARY, m.state)
        val geofence = effects.filterIsInstance<Effect.SetStationaryGeofence>().single()
        assertEquals(1.5, geofence.latitude, 0.0)
        assertEquals(2.5, geofence.longitude, 0.0)
        // Stationary stays hardware-off: no continuous updates.
        assertTrue(effects.none { it is Effect.StartLocationUpdates })
    }

    @Test
    fun `resume in STATIONARY without an anchor leaves the geofence unarmed`() {
        val m = machine()
        m.restore(State.STATIONARY, odometer = 0f)
        val effects = m.resume(null)
        assertEquals(State.STATIONARY, m.state)
        assertTrue(effects.none { it is Effect.SetStationaryGeofence })
    }

    @Test
    fun `stop timer elapsing drives MOVING to STATIONARY`() {
        val m = machine(Config(stopTimeout = 1f)) // 1 minute
        m.start()
        now = 1_000
        m.onLocation(fix(speed = 0f, at = now)) // slow: anchors lastFix, arms slowSince
        now += 61_000 // past the 1-minute timeout
        val effects = m.onTick()
        assertEquals(State.STATIONARY, m.state)
        assertTrue(effects.any { it is Effect.SetStationaryGeofence })
        assertTrue(effects.any { it is Effect.StopLocationUpdates })
    }

    @Test
    fun `stationary exit returns to MOVING`() {
        val m = machine()
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        val effects = m.onStationaryExit(fix(lat = 10.01, speed = 1f))
        assertEquals(State.MOVING, m.state)
        assertTrue(effects.any { it is Effect.StartLocationUpdates })
    }

    @Test
    fun `moving activity while stationary wakes the machine`() {
        val m = machine(Config(minimumActivityConfidence = 50))
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        val effects = m.onActivityChange("walking", 90)
        assertEquals(State.MOVING, m.state)
        assertTrue(effects.any { it is Effect.StartLocationUpdates })
    }

    // --- onPlatformStationary (the new iOS 17+ input, never called on Android) -

    @Test
    fun `onPlatformStationary(true) parks the machine like the OS pausing updates`() {
        val m = machine()
        m.start()
        m.onLocation(fix(speed = 1f)) // anchor a fix; still MOVING
        val effects = m.onPlatformStationary(true)
        assertEquals(State.STATIONARY, m.state)
        assertTrue(effects.any { it is Effect.SetStationaryGeofence })
        assertTrue(effects.any { it is Effect.StopLocationUpdates })
    }

    @Test
    fun `onPlatformStationary(false) resumes MOVING from STATIONARY`() {
        val m = machine()
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        assertEquals(State.STATIONARY, m.state)
        val effects = m.onPlatformStationary(false)
        assertEquals(State.MOVING, m.state)
        assertTrue(effects.any { it is Effect.StartLocationUpdates })
    }

    @Test
    fun `onPlatformStationary is a no-op while STOPPED`() {
        val m = machine()
        assertTrue(m.onPlatformStationary(true).isEmpty())
        assertTrue(m.onPlatformStationary(false).isEmpty())
        assertEquals(State.STOPPED, m.state)
    }

    @Test
    fun `onPlatformStationary(true) is idempotent once STATIONARY`() {
        val m = machine()
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        assertTrue(m.onPlatformStationary(true).isEmpty())
        assertEquals(State.STATIONARY, m.state)
    }

    // --- platform-managed tier (iOS 17+; never enabled on Android) -----------

    @Test
    fun `platform-managed tier disables the software stop timer`() {
        val m = machine(Config(stopTimeout = 1f))
        m.setPlatformManagesMotion(true)
        m.start()
        now = 1_000
        m.onLocation(fix(speed = 0f, at = now)) // slow, but no software stop detection now
        now += 61_000
        assertTrue(m.onTick().isEmpty())
        // Only onPlatformStationary may park on this tier; the timer must not.
        assertEquals(State.MOVING, m.state)
    }

    @Test
    fun `platform-managed tier still parks via onPlatformStationary`() {
        val m = machine()
        m.setPlatformManagesMotion(true)
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        assertEquals(State.STATIONARY, m.state)
    }

    // --- speedJumpFilter (odometer guard; pure Haversine, JVM-testable) ------

    @Test
    fun `speedJumpFilter rejects a GPS-jump segment from the odometer`() {
        val m = machine(Config(speedJumpFilter = 300f))
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, lon = 20.0, accuracy = 5f, at = now)) // anchor; no prior
        now = 3_000 // 2s later
        // ~1.5 km north in 2s ⇒ ~750 m/s, far above 300 ⇒ excluded.
        m.onLocation(fix(lat = 10.0135, lon = 20.0, accuracy = 5f, at = now))
        assertEquals(0f, m.odometer, 1f)
    }

    @Test
    fun `speedJumpFilter disabled (0) lets the jump through`() {
        val m = machine(Config(speedJumpFilter = 0f))
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, lon = 20.0, accuracy = 5f, at = now))
        now = 3_000
        m.onLocation(fix(lat = 10.0135, lon = 20.0, accuracy = 5f, at = now))
        assertTrue("expected the ~1.5km jump to count", m.odometer > 1_000f)
    }

    @Test
    fun `normal movement still accumulates with speedJumpFilter on`() {
        val m = machine(Config(speedJumpFilter = 300f))
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, lon = 20.0, accuracy = 5f, at = now))
        now = 11_000 // 10s later
        // ~11 m north (0.0001°) ⇒ ~1.1 m/s walking ⇒ accepted.
        m.onLocation(fix(lat = 10.0001, lon = 20.0, accuracy = 5f, at = now))
        assertTrue("expected ~11m accumulated, got ${m.odometer}", m.odometer in 8f..15f)
    }

    // --- fix & activity filtering (M4 batch 1) -------------------------------

    @Test
    fun `triggerActivities limits which activities wake the machine`() {
        val m = machine(Config(triggerActivities = listOf("in_vehicle")))
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        assertEquals(State.STATIONARY, m.state)
        // Not in the list → ignored.
        assertTrue(m.onActivityChange("walking", 90).isEmpty())
        assertEquals(State.STATIONARY, m.state)
        // In the list → wakes.
        m.onActivityChange("in_vehicle", 90)
        assertEquals(State.MOVING, m.state)
    }

    @Test
    fun `desiredOdometerAccuracy excludes coarse fixes from the odometer`() {
        val m = machine(Config(desiredOdometerAccuracy = 20f))
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, lon = 20.0, accuracy = 5f, at = now))
        now = 11_000
        // ~11 m away but accuracy 50 m (> 20) ⇒ too coarse for the odometer.
        m.onLocation(fix(lat = 10.0001, lon = 20.0, accuracy = 50f, at = now))
        assertEquals(0f, m.odometer, 0.5f)
    }

    @Test
    fun `identical locations are dropped from the record by default`() {
        val m = machine()
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, lon = 20.0, at = now))
        now = 2_000
        val effects = m.onLocation(fix(lat = 10.0, lon = 20.0, at = now))
        assertTrue(effects.none { it is Effect.RecordLocation })
    }

    @Test
    fun `allowIdenticalLocations keeps duplicate records`() {
        val m = machine(Config(allowIdenticalLocations = true))
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, lon = 20.0, at = now))
        now = 2_000
        val effects = m.onLocation(fix(lat = 10.0, lon = 20.0, at = now))
        assertTrue(effects.any { it is Effect.RecordLocation })
    }

    @Test
    fun `locationUpdateInterval overrides the accuracy-derived interval`() {
        val m = machine(Config(locationUpdateInterval = 7_777L))
        val effects = m.start()
        val start = effects.filterIsInstance<Effect.StartLocationUpdates>().single()
        assertEquals(7_777L, start.intervalMs)
    }

    @Test
    fun `locationUpdateInterval 0 falls back to the accuracy-derived interval`() {
        val m = machine(Config(desiredAccuracy = 100, locationUpdateInterval = 0L))
        val effects = m.start()
        val start = effects.filterIsInstance<Effect.StartLocationUpdates>().single()
        assertEquals(30_000L, start.intervalMs)
    }

    // --- auto-stop policy (M4 batch 2) ---------------------------------------

    @Test
    fun `stopOnStationary ends the session instead of parking`() {
        val m = machine(Config(stopOnStationary = true))
        m.start()
        m.onLocation(fix(speed = 1f)) // anchor a fix
        val effects = m.changePace(false) // would normally park
        assertEquals(State.STOPPED, m.state)
        assertTrue(effects.any { it is Effect.RequestStop })
        assertTrue(effects.none { it is Effect.SetStationaryGeofence })
    }

    @Test
    fun `stopAfterElapsedMinutes ends the session after the limit`() {
        val m = machine(Config(stopAfterElapsedMinutes = 10))
        m.start() // startedAt = 0
        m.onLocation(fix(speed = 1f))
        now = 11 * 60_000L
        val effects = m.onTick()
        assertEquals(State.STOPPED, m.state)
        assertTrue(effects.any { it is Effect.RequestStop })
    }

    @Test
    fun `stopAfterElapsedMinutes does not stop before the limit`() {
        val m = machine(Config(stopAfterElapsedMinutes = 10))
        m.start()
        m.onLocation(fix(speed = 1f))
        now = 5 * 60_000L
        m.onTick()
        assertEquals(State.MOVING, m.state)
    }

    // --- isMoving (initial-state flag) ---------------------------------------

    @Test
    fun `isMoving=false arms the stationary geofence on the first fix`() {
        val m = machine(Config(isMoving = false))
        val startEffects = m.start()
        assertEquals(State.MOVING, m.state) // needs a fix before it can park
        assertTrue(startEffects.any { it is Effect.StartLocationUpdates })
        now = 1_000
        val effects = m.onLocation(fix(speed = 0f, at = now))
        assertEquals(State.STATIONARY, m.state)
        assertTrue(effects.any { it is Effect.SetStationaryGeofence })
        assertTrue(effects.any { it is Effect.StopLocationUpdates })
    }

    @Test
    fun `isMoving=true (default) keeps streaming after the first fix`() {
        val m = machine(Config(stopTimeout = 5f))
        m.start()
        now = 1_000
        m.onLocation(fix(speed = 0f, at = now))
        assertEquals(State.MOVING, m.state) // settles only once stopTimeout elapses
    }

    @Test
    fun `isMoving=false initial arm is one-shot, not repeated after resuming`() {
        val m = machine(Config(isMoving = false))
        m.start()
        now = 1_000
        m.onLocation(fix(lat = 10.0, speed = 0f, at = now)) // arms stationary
        assertEquals(State.STATIONARY, m.state)
        m.onPlatformStationary(false) // resume moving
        assertEquals(State.MOVING, m.state)
        now = 2_000
        // A slow fix must not re-arm instantly; only the normal stop timer may.
        m.onLocation(fix(lat = 10.0, speed = 0f, at = now))
        assertEquals(State.MOVING, m.state)
    }

    // --- motionTriggerDelay (debounced wake) ---------------------------------

    @Test
    fun `motionTriggerDelay holds a wake trigger until the debounce elapses`() {
        val m = machine(Config(motionTriggerDelay = 5_000))
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        assertEquals(State.STATIONARY, m.state)
        // Activity wants to wake us, but the trigger is held, not engaged.
        val held = m.onActivityChange("walking", 90)
        assertEquals(State.STATIONARY, m.state)
        assertTrue(held.none { it is Effect.StartLocationUpdates })
        // Before the debounce: still held.
        now += 3_000
        assertEquals(State.STATIONARY, m.onTick().let { m.state })
        // After the debounce: confirmed.
        now += 3_000
        val confirmed = m.onTick()
        assertEquals(State.MOVING, m.state)
        assertTrue(confirmed.any { it is Effect.StartLocationUpdates })
    }

    @Test
    fun `a confident still activity cancels a held motion trigger`() {
        val m = machine(Config(motionTriggerDelay = 5_000))
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        m.onActivityChange("walking", 90) // arm
        assertEquals(State.STATIONARY, m.state)
        m.onActivityChange("still", 90) // cancel
        now += 10_000
        m.onTick()
        assertEquals(State.STATIONARY, m.state) // never woke
    }

    @Test
    fun `motionTriggerDelay also debounces a stationary-geofence exit`() {
        val m = machine(Config(motionTriggerDelay = 4_000))
        m.start()
        m.onLocation(fix(speed = 1f))
        m.onPlatformStationary(true)
        val exit = m.onStationaryExit(fix(lat = 10.01, speed = 1f))
        assertEquals(State.STATIONARY, m.state) // held, not immediate
        assertTrue(exit.none { it is Effect.StartLocationUpdates })
        now += 5_000
        m.onTick()
        assertEquals(State.MOVING, m.state)
    }

    @Test
    fun `onPlatformStationary(true) cannot park without a fix to anchor`() {
        val m = machine()
        m.start() // MOVING but no fix seen yet
        val effects = m.onPlatformStationary(true)
        // No anchor → stays MOVING, same guard as toStationary() everywhere else.
        assertEquals(State.MOVING, m.state)
        assertTrue(effects.none { it is Effect.SetStationaryGeofence })
    }
}
