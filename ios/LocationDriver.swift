import CoreLocation
import Foundation

/**
 The location-producing surface `TrackingController` drives, abstracted from the
 hardware behind it.

 This is the seam the tiered iOS rewrite (roadmap M1) turns on. The controller
 applies `MotionStateMachine` effects against a `LocationDriver`, never against a
 concrete CoreLocation type, so a later tier can swap the implementation behind
 `#available` without the effect-application code changing:

 - **Legacy (iOS 16.4–):** `LocationEngine`, backed by one shared
   `CLLocationManager` with `startUpdatingLocation`. The conformance is below.
 - **Modern (iOS 17+, slice 2):** a `LiveUpdatesDriver` over
   `CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession`. `liveUpdates`
   pauses itself while stationary and resumes on its own, so that driver will
   call `MotionStateMachine.onPlatformStationary(isStationary:)` (added in slice
   1a) in place of the software stop-timer, and make the significant-change
   backstop a no-op.

 Fix *delivery* is intentionally not on this protocol yet: the Legacy driver
 delivers through the shared `CLLocationManagerDelegate` (see
 `LocationEngine.Listener`), while the modern driver will deliver from its own
 `for await` loop. A driver delegate is introduced in slice 2 alongside the
 first implementation that needs it, rather than guessed at here.
 */
protocol LocationDriver: AnyObject {
  /// Begin continuous updates with this effective distance filter.
  func startUpdates(config: Config, distanceFilter: Double)
  func stopUpdates()

  /// Significant-change backstop that can wake a suspended app after ~500m of
  /// travel. The live-updates tier relaunches itself, so its conformer makes
  /// these no-ops.
  func startSignificantChangeMonitoring()
  func stopSignificantChangeMonitoring()

  /// One-shot fix, used by `getCurrentPosition` and the user-geofence handler.
  func requestSingleFix(timeout: TimeInterval, completion: @escaping (CLLocation?) -> Void)
}

/// `LocationEngine` is the Legacy conformer. It already exposes exactly this
/// surface over its shared `CLLocationManager`; the controller reaches those
/// methods through `LocationDriver` so slice 2 can substitute a driver.
extension LocationEngine: LocationDriver {}
