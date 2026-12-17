import CoreLocation
import Foundation

/**
 The motion state machine — iOS half. Mirrors `MotionStateMachine.kt`
 deliberately: when the two drift, behaviour diverges between platforms and the
 library stops being trustworthy. Change both together.

 See the Kotlin file for the full rationale. The short version: continuous GPS
 is the single largest battery cost a tracking app has, so we run it only while
 the device is actually moving, and hold a single region monitor while it is not.

 ## iOS-specific notes

 - In `stationary` we both monitor a `CLCircularRegion` *and* start the
   significant-change service. The region gives tight reaction; the
   significant-change service is the backstop that can wake a suspended app.
 - `allowsBackgroundLocationUpdates` is toggled with the state, not left on —
   leaving it on with no active request still shows the blue status bar on some
   iOS versions and alarms users.
 - This type touches no CoreLocation APIs, so it unit-tests on its own.
 */
final class MotionStateMachine {

  enum State: String {
    case stopped, moving, stationary
  }

  enum Effect {
    case startLocationUpdates(distanceFilter: Double)
    case stopLocationUpdates
    case setStationaryRegion(latitude: Double, longitude: Double, radius: Double)
    case clearStationaryRegion
    case emitMotionChange(isMoving: Bool, fix: Fix)
    case recordLocation(fix: Fix, isMoving: Bool)
    case log(String)
    /// The machine ended its own session (stopOnStationary / stopAfterElapsed
    /// Minutes). The host must tear the session down as if `stop()` were called;
    /// the machine is already in `.stopped` when this is emitted.
    case requestStop
  }

  struct Fix {
    let timestamp: Date
    let latitude: Double
    let longitude: Double
    let accuracy: Double
    let speed: Double?
    var altitude: Double?
    var heading: Double?
    /// True when this fix came from a route replay rather than real hardware
    /// (see `SimulatedLocationDriver`). The machine ignores it; it only rides
    /// through to the persisted record. Twin of `Fix.mock` on Android.
    var mock: Bool = false

    init(from location: CLLocation) {
      timestamp = location.timestamp
      latitude = location.coordinate.latitude
      longitude = location.coordinate.longitude
      accuracy = location.horizontalAccuracy
      // CoreLocation reports -1 for "unknown", which would read as reverse
      // motion if passed straight through.
      speed = location.speed >= 0 ? location.speed : nil
      altitude = location.verticalAccuracy >= 0 ? location.altitude : nil
      heading = location.course >= 0 ? location.course : nil
    }

    init(
      timestamp: Date, latitude: Double, longitude: Double, accuracy: Double,
      speed: Double?, altitude: Double? = nil, heading: Double? = nil
    ) {
      self.timestamp = timestamp
      self.latitude = latitude
      self.longitude = longitude
      self.accuracy = accuracy
      self.speed = speed
      self.altitude = altitude
      self.heading = heading
    }
  }

  private(set) var state: State = .stopped
  private(set) var odometer: Double = 0

  private var config: Config
  private let now: () -> Date

  private var lastFix: Fix?
  private var slowSince: Date?
  private var exitSeenAt: Date?
  private var currentDistanceFilter: Double = 0

  /// isMoving=false: start() has asked to settle into `.stationary` as soon as
  /// the first usable fix arrives (needed to place the region), instead of
  /// streaming until stopTimeout. Consumed once. Twin of the Kotlin field.
  private var pendingInitialStationary = false

  /// motionTriggerDelay: when an automatic wake trigger is being held, the time
  /// it was first seen. `onTick` confirms the move once the debounce elapses; a
  /// confident "still" cancels it. Nil when nothing is held.
  private var moveTriggerSince: Date?

  /// When the current tracking session began, for stopAfterElapsedMinutes.
  /// In-memory only: a process relaunch restarts it (we do not persist the
  /// original session start), so the elapsed clock resets on relaunch.
  private var startedAt: Date?

  /// iOS 17+ only: when the platform owns pause/resume (`liveUpdates`), the
  /// machine demotes to policy — it stops running the software stop-timer and
  /// lets `onPlatformStationary` be the sole moving↔stationary trigger, because
  /// the OS has sensor data we do not. Never set on the Legacy tier; the Android
  /// twin never sets it (FusedLocationProvider has no equivalent signal).
  private var platformManagesMotion = false

  /// ~5 m/s ≈ 18 km/h. Below this, no elasticity is applied.
  private static let referenceSpeed: Double = 5
  private static let maxElasticitySteps: Double = 20

  init(config: Config, now: @escaping () -> Date = Date.init) {
    self.config = config
    self.now = now
  }

  func update(config: Config) {
    self.config = config
  }

  func restore(state: State, odometer: Double) {
    self.state = state
    self.odometer = odometer
    // We don't persist the original session start, so measure the elapsed
    // timeout from this relaunch when restoring into an active session.
    startedAt = state != .stopped ? now() : nil
  }

  func setOdometer(_ value: Double) {
    odometer = value
  }

  /// See `platformManagesMotion`. Set true only on the iOS 17+ tier.
  func setPlatformManagesMotion(_ enabled: Bool) {
    platformManagesMotion = enabled
  }

  // MARK: - Transitions

  func start() -> [Effect] {
    guard state == .stopped else { return [] }
    // Begin in moving: a stationary region cannot be placed without a fix. With
    // isMoving=true (default) the first stop-detection cycle settles it within
    // stopTimeout; with isMoving=false we arm the region on the first fix (see
    // onLocation). Not on the platform-managed tier, where the OS owns
    // pause/resume. Keep twin with the Kotlin start().
    state = .moving
    slowSince = nil
    moveTriggerSince = nil
    startedAt = now()
    pendingInitialStationary = !config.isMoving && !platformManagesMotion
    currentDistanceFilter = effectiveDistanceFilter(speed: nil)
    let log = pendingInitialStationary
      ? "start → moving (awaiting first fix to arm stationary)"
      : "start → moving (awaiting first fix)"
    return [
      .log(log),
      .startLocationUpdates(distanceFilter: currentDistanceFilter),
    ]
  }

  /// Re-arm hardware for an already-active session after a process relaunch
  /// (reboot, or an OS relaunch of a terminated app). `restore` only
  /// re-establishes in-memory state; it does not touch hardware, so without this
  /// the location clients and stationary region stay dark after a kill and the
  /// session silently dies. Distinct from `start`, which begins a fresh session
  /// and is deliberately a no-op unless `.stopped`.
  ///
  /// `anchor` is the newest known fix, needed to replace the stationary region
  /// because the machine does not persist its own lastFix across a relaunch;
  /// callers pass the last persisted location. It is unused in `.moving`. Returns
  /// empty for `.stopped`. Keep twin with the Kotlin resume().
  func resume(anchor: Fix? = nil) -> [Effect] {
    switch state {
    case .stopped:
      return []
    case .moving:
      if let anchor { lastFix = anchor }
      currentDistanceFilter = effectiveDistanceFilter(speed: nil)
      return [
        .log("resume → moving (re-arming location)"),
        .startLocationUpdates(distanceFilter: currentDistanceFilter),
      ]
    case .stationary:
      guard let anchor else {
        // No fix to centre the region on. Leaving it unarmed is safer than
        // guessing; the next foreground start or fix re-arms it.
        return [.log("resume → stationary but no anchor fix; region not re-armed")]
      }
      lastFix = anchor
      return [
        .log("resume → stationary (re-arming stationary region)"),
        .setStationaryRegion(
          latitude: anchor.latitude, longitude: anchor.longitude,
          radius: config.stationaryRadius),
      ]
    }
  }

  func stop() -> [Effect] {
    guard state != .stopped else { return [] }
    state = .stopped
    slowSince = nil
    exitSeenAt = nil
    moveTriggerSince = nil
    pendingInitialStationary = false
    startedAt = nil
    return [.log("stop → stopped"), .stopLocationUpdates, .clearStationaryRegion]
  }

  func changePace(isMoving: Bool) -> [Effect] {
    guard state != .stopped else { return [] }
    return isMoving ? toMoving("changePace(true)") : toStationary("changePace(false)")
  }

  // MARK: - Observations

  func onLocation(_ fix: Fix) -> [Effect] {
    if config.locationAccuracyFilter > 0, fix.accuracy > config.locationAccuracyFilter {
      return [
        .log("discarded fix: accuracy \(fix.accuracy)m > \(config.locationAccuracyFilter)m")
      ]
    }

    let previous = lastFix
    accumulateOdometer(fix)
    lastFix = fix

    guard state != .stopped else { return [] }

    // Suppress a fix identical to the previous position unless explicitly
    // allowed. Stop detection below still runs on it.
    let identical = !config.allowIdenticalLocations
      && previous?.latitude == fix.latitude && previous?.longitude == fix.longitude
    var effects: [Effect] = identical ? [] : [.recordLocation(fix: fix, isMoving: state == .moving)]

    if state == .stationary {
      return effects + evaluateExit(fix)
    }

    // isMoving=false: the first usable fix arms the stationary region directly.
    if pendingInitialStationary {
      pendingInitialStationary = false
      return effects + toStationary("isMoving=false: initial stationary")
    }

    guard !config.disableStopDetection else { return effects }

    // On the platform-managed tier the OS decides when we have stopped
    // (onPlatformStationary); running the software stop-timer too would race it
    // and could tear down the liveUpdates session. Still record + odometer above.
    guard !platformManagesMotion else { return effects }

    let speed = fix.speed ?? inferredSpeed(fix)

    if speed < config.stopSpeedThreshold {
      let since = slowSince ?? fix.timestamp
      if slowSince == nil { slowSince = since }
      if fix.timestamp.timeIntervalSince(since) >= config.stopTimeout * 60 {
        effects += toStationary(
          String(format: "speed %.2fm/s below threshold for %.0fs", speed,
                 fix.timestamp.timeIntervalSince(since))
        )
      }
    } else {
      if slowSince != nil { effects.append(.log("movement resumed; stop timer reset")) }
      slowSince = nil
      let next = effectiveDistanceFilter(speed: speed)
      if next != currentDistanceFilter {
        currentDistanceFilter = next
        effects.append(.startLocationUpdates(distanceFilter: next))
      }
    }

    return effects
  }

  func onStationaryExit(fix: Fix?) -> [Effect] {
    guard state == .stationary else { return [] }
    exitSeenAt = now()
    let tail = fix.map { evaluateExit($0) } ?? armMotionTrigger("stationary exit (no fix yet)")
    return [.log("stationary region exit")] + tail
  }

  func onActivityChange(type: String, confidence: Int) -> [Effect] {
    guard !config.disableMotionActivityUpdates,
          confidence >= config.minimumActivityConfidence,
          state == .stationary
    else { return [] }
    // A confident "still"/"unknown" cancels a motionTriggerDelay still being
    // held — the motion that armed it did not persist.
    if moveTriggerSince != nil, type == "still" || type == "unknown" {
      moveTriggerSince = nil
      return [.log("motion trigger cancelled (\(type))")]
    }
    guard type != "still", type != "unknown",
          config.triggerActivities.isEmpty || config.triggerActivities.contains(type)
    else { return [] }
    return armMotionTrigger("activity=\(type) confidence=\(confidence)")
  }

  func onTick() -> [Effect] {
    guard state != .stopped else { return [] }
    // Session timeout is checked in any active state (it must fire while
    // stationary too, not only while moving).
    if let ended = stopAfterElapsedCheck() { return ended }
    // motionTriggerDelay: confirm a held wake trigger once the debounce elapses.
    // Serviced here, so the effective resolution is the host's tick interval.
    if let armed = moveTriggerSince, state == .stationary,
       now().timeIntervalSince(armed) * 1000 >= Double(config.motionTriggerDelay) {
      return toMoving("motion trigger delay elapsed")
    }
    guard state == .moving, !config.disableStopDetection, !platformManagesMotion,
          let since = slowSince else { return [] }
    guard now().timeIntervalSince(since) >= config.stopTimeout * 60 else { return [] }
    return toStationary("stop timer elapsed with no further movement")
  }

  /// The platform told us whether the device is stationary.
  ///
  /// On iOS 17+, `CLLocationUpdate.liveUpdates` pauses itself when the device
  /// stops and resumes on its own; that tier calls this input in place of the
  /// software `stopTimeout` countdown, because the OS has motion-sensor data we
  /// do not. The Android twin never calls this (FusedLocationProvider has no
  /// equivalent signal); it exists on both machines only to keep them
  /// line-for-line comparable. See the Kotlin twin.
  ///
  /// Idempotent: a confirmation matching the current state is a no-op.
  func onPlatformStationary(isStationary: Bool) -> [Effect] {
    guard state != .stopped else { return [] }
    return isStationary
      ? toStationary("platform reported stationary")
      : toMoving("platform reported moving")
  }

  // MARK: - Internals

  private func evaluateExit(_ fix: Fix) -> [Effect] {
    if config.stopDetectionDelay > 0 {
      let seenAt = exitSeenAt ?? now()
      if exitSeenAt == nil { exitSeenAt = seenAt }
      if now().timeIntervalSince(seenAt) < config.stopDetectionDelay * 60 {
        return [.log("exit held for stopDetectionDelay")]
      }
    }
    return armMotionTrigger("confirmed exit")
  }

  /// Engage moving from an *automatic* wake trigger (region exit, activity),
  /// honoring motionTriggerDelay. With a delay set, hold in `.stationary` and let
  /// `onTick` confirm after the debounce, so a brief false trigger does not spin
  /// GPS up; a confident "still" cancels it. Manual `changePace` and the
  /// authoritative `onPlatformStationary` bypass this. Keep twin with Kotlin.
  private func armMotionTrigger(_ reason: String) -> [Effect] {
    guard config.motionTriggerDelay > 0, state == .stationary else { return toMoving(reason) }
    if moveTriggerSince == nil { moveTriggerSince = now() }
    return [.log("motion trigger armed (\(reason)); holding \(config.motionTriggerDelay)ms")]
  }

  private func toMoving(_ reason: String) -> [Effect] {
    guard state != .moving else { return [] }
    state = .moving
    slowSince = nil
    exitSeenAt = nil
    moveTriggerSince = nil
    pendingInitialStationary = false
    currentDistanceFilter = effectiveDistanceFilter(speed: lastFix?.speed)
    var effects: [Effect] = [
      .log("→ moving (\(reason))"),
      .clearStationaryRegion,
      .startLocationUpdates(distanceFilter: currentDistanceFilter),
    ]
    if let fix = lastFix {
      effects.append(.emitMotionChange(isMoving: true, fix: fix))
    }
    return effects
  }

  /// stopAfterElapsedMinutes: end the whole session once the configured minutes
  /// have passed since it started. Returns the stop effects when due, else nil.
  private func stopAfterElapsedCheck() -> [Effect]? {
    guard config.stopAfterElapsedMinutes > 0, let since = startedAt else { return nil }
    guard now().timeIntervalSince(since) >= Double(config.stopAfterElapsedMinutes) * 60 else {
      return nil
    }
    return endSession("stopAfterElapsedMinutes")
  }

  /// End the session from within the machine (stopOnStationary / stopAfterElapsed
  /// Minutes). Transitions to `.stopped` and asks the host to tear down via
  /// `.requestStop`; `stop()` stays the host-initiated path. Keep twin with Kotlin.
  private func endSession(_ reason: String) -> [Effect] {
    let anchor = lastFix
    state = .stopped
    slowSince = nil
    exitSeenAt = nil
    moveTriggerSince = nil
    pendingInitialStationary = false
    startedAt = nil
    var effects: [Effect] = [
      .log("→ stopped (\(reason))"), .stopLocationUpdates, .clearStationaryRegion,
    ]
    if let anchor { effects.append(.emitMotionChange(isMoving: false, fix: anchor)) }
    effects.append(.requestStop)
    return effects
  }

  private func toStationary(_ reason: String) -> [Effect] {
    guard state != .stationary else { return [] }
    guard let anchor = lastFix else {
      return [.log("cannot go stationary without a fix; staying moving")]
    }
    // stopOnStationary: parking ends the session instead of arming a region.
    if config.stopOnStationary { return endSession("stopOnStationary: \(reason)") }
    state = .stationary
    slowSince = nil
    exitSeenAt = nil
    moveTriggerSince = nil
    return [
      .log("→ stationary (\(reason))"),
      .stopLocationUpdates,
      .setStationaryRegion(
        latitude: anchor.latitude,
        longitude: anchor.longitude,
        radius: config.stationaryRadius
      ),
      .emitMotionChange(isMoving: false, fix: anchor),
    ]
  }

  /// See the Kotlin twin for the reasoning behind this curve.
  func effectiveDistanceFilter(speed: Double?) -> Double {
    let base = config.distanceFilter
    let multiplier = config.elasticityMultiplier
    guard base > 0, multiplier > 0, let speed, speed > Self.referenceSpeed else { return base }
    let steps = max(1, ((speed / Self.referenceSpeed) * multiplier).rounded())
    return min(base * steps, base * Self.maxElasticitySteps)
  }

  private func inferredSpeed(_ fix: Fix) -> Double {
    guard let previous = lastFix else { return 0 }
    let elapsed = fix.timestamp.timeIntervalSince(previous.timestamp)
    guard elapsed > 0 else { return 0 }
    return distance(from: previous, to: fix) / elapsed
  }

  private func accumulateOdometer(_ fix: Fix) {
    guard let previous = lastFix else { return }
    // Odometer-specific accuracy gate: a fix too coarse for distance maths is
    // skipped here even when it passed locationAccuracyFilter for recording.
    if config.desiredOdometerAccuracy > 0, fix.accuracy > config.desiredOdometerAccuracy { return }
    let metres = distance(from: previous, to: fix)
    // Jitter rejection: without this, a phone on a desk accrues kilometres.
    let noiseFloor = (previous.accuracy + fix.accuracy) / 2
    guard metres > noiseFloor else { return }
    // Upper bound: reject a segment whose implied speed is physically impossible.
    // A stale/cached fix — often with *good* accuracy, so the noise floor above
    // misses it — teleports the position and would otherwise inflate the odometer.
    // Device-verified bug (2026-12-06, Android): 0 -> ~22 km in ~84 s right after
    // start(), reported speed 0. Keep identical to MotionStateMachine.kt.
    if config.speedJumpFilter > 0 {
      let elapsedSeconds = fix.timestamp.timeIntervalSince(previous.timestamp)
      if elapsedSeconds > 0, metres / elapsedSeconds > config.speedJumpFilter { return }
    }
    odometer += metres
  }

  /// Great-circle distance in metres (Haversine). Pure maths on purpose: it keeps
  /// this class free of CoreLocation for its odometer/speed logic, so it unit-tests
  /// on its own, and makes the two state-machine twins compute distance identically
  /// (the Swift side used `CLLocation` and the Kotlin side Android's helper, which
  /// drifted). Spherical, so it differs from WGS84 by well under 1% — negligible
  /// beside GPS noise. Keep identical to MotionStateMachine.kt.
  private func distance(from a: Fix, to b: Fix) -> Double {
    let earthRadius = 6_371_000.0
    let dLat = (b.latitude - a.latitude) * .pi / 180
    let dLon = (b.longitude - a.longitude) * .pi / 180
    let sinLat = sin(dLat / 2)
    let sinLon = sin(dLon / 2)
    let h = sinLat * sinLat
      + cos(a.latitude * .pi / 180) * cos(b.latitude * .pi / 180) * sinLon * sinLon
    return earthRadius * 2 * atan2(sqrt(h), sqrt(1 - h))
  }
}
