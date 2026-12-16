import CoreLocation
import Foundation

/**
 Replays a route as synthetic `CLLocation` fixes on a timer, so tracking can be
 exercised without physically moving (see `BackgroundGeolocation.startSimulation`).

 It is a `LocationDriver`, so `TrackingController` starts and stops it exactly
 where it would the live-updates or legacy driver: the fixes flow through the
 same `ingest(location:)` pipeline — motion machine, odometer, persistence, HTTP
 sync — as real ones. The geometry is in the pure `SimulatedTrack`; this class
 owns only the clock and builds the `CLLocation`.

 Twin of `RouteSimulator.kt`.
 */
final class SimulatedLocationDriver: LocationDriver {

  struct Spec {
    let points: [SimulatedTrack.Point]
    /// Travel speed in metres per second (constant-speed mode).
    let speed: Double
    /// Seconds between emitted fixes.
    let interval: TimeInterval
    /// Restart from the first point after the last.
    let loop: Bool
    /// Reported horizontal accuracy in metres.
    let accuracy: Double
    /// Epoch-ms per point from a recorded track; nil for constant speed.
    var times: [Int64]? = nil
    /// Replay at the recorded pace (needs `times`) rather than `speed`.
    var useRecordedTime: Bool = false
    /// Multiplier on recorded time: 1 real-time, 10 is ten times faster.
    var timeScale: Double = 1
  }

  weak var driverDelegate: LocationDriverDelegate?

  private let spec: Spec
  private let track: SimulatedTrack
  /// Recorded-pace playback, only when asked for and the times are usable.
  private let timed: Bool
  private var timer: Timer?
  private var travelled: Double = 0
  private var elapsedMs: Int64 = 0

  init(spec: Spec) {
    self.spec = spec
    self.track = SimulatedTrack(points: spec.points, times: spec.useRecordedTime ? spec.times : nil)
    self.timed = spec.useRecordedTime && track.totalDuration > 0
  }

  // distanceFilter is ignored: the replay is time-based, and the machine's
  // elastic filter still runs on the fixes it produces.
  func startUpdates(config: Config, distanceFilter: Double) {
    guard timer == nil else { return }  // idempotent: already replaying
    travelled = 0
    elapsedMs = 0
    // The Timer is scheduled on (and fires on) the main run loop, where the
    // @MainActor delegate lives, so `assumeIsolated` below is valid.
    let timer = Timer(timeInterval: spec.interval, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated { self?.emitNext() }
    }
    RunLoop.main.add(timer, forMode: .common)
    self.timer = timer
    // Emit the first fix immediately rather than after one interval.
    MainActor.assumeIsolated { emitNext() }
  }

  func stopUpdates() {
    timer?.invalidate()
    timer = nil
  }

  // No significant-change backstop for a replay.
  func startSignificantChangeMonitoring() {}
  func stopSignificantChangeMonitoring() {}

  @MainActor
  private func emitNext() {
    let sample = timed ? track.sample(atTime: Int64(Double(elapsedMs) * spec.timeScale)) : track.sample(at: travelled)
    let location = CLLocation(
      coordinate: CLLocationCoordinate2D(latitude: sample.latitude, longitude: sample.longitude),
      altitude: 0,
      horizontalAccuracy: spec.accuracy,
      verticalAccuracy: -1,
      course: sample.bearing,
      speed: timed ? sample.speed : spec.speed,
      timestamp: Date()
    )
    driverDelegate?.locationDriver(self, didUpdate: location)

    if timed {
      elapsedMs += Int64(spec.interval * 1000)
      if Double(elapsedMs) * spec.timeScale > Double(track.totalDuration) {
        if spec.loop {
          elapsedMs = 0
        } else {
          stopUpdates()  // reached the end of a one-shot route
        }
      }
    } else {
      travelled += spec.speed * spec.interval
      if travelled > track.totalLength {
        if spec.loop && track.totalLength > 0 {
          travelled = travelled.truncatingRemainder(dividingBy: track.totalLength)
        } else {
          stopUpdates()  // reached the end of a one-shot route
        }
      }
    }
  }
}
