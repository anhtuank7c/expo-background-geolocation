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

 Fix delivery differs by tier: the Legacy driver delivers through the shared
 `CLLocationManagerDelegate` (see `LocationEngine.Listener`), while
 `LiveUpdatesDriver` pushes from its own `for await` loop through
 `LocationDriverDelegate`. The delegate is not on this protocol — only the
 modern driver has one, and the controller sets it on the concrete type at
 creation — so the Legacy path keeps its verified delivery untouched.

 One-shot fixes (`getCurrentPosition`, the user-geofence handler) are a host
 concern, not a driver one: they always go through the shared
 `CLLocationManager`'s `requestLocation`, on every tier, so they are not on this
 protocol.
 */
protocol LocationDriver: AnyObject {
  /// Begin continuous updates with this effective distance filter. Idempotent:
  /// on the live-updates tier a second call while running only updates the
  /// software filter, it does not restart the session.
  func startUpdates(config: Config, distanceFilter: Double)
  func stopUpdates()

  /// Significant-change backstop that can wake a suspended app after ~500m of
  /// travel. The live-updates tier relaunches itself, so its conformer makes
  /// these no-ops.
  func startSignificantChangeMonitoring()
  func stopSignificantChangeMonitoring()
}

/**
 How a driver pushes observations back to the controller.

 Only `LiveUpdatesDriver` uses this (the Legacy `LocationEngine` delivers through
 its `CLLocationManagerDelegate` → `Listener`). The conformer (`TrackingController`)
 is `@MainActor`, so this protocol is too: the driver's `for await` loop produces
 updates off the main thread and must hop to the main actor (which it already
 does via `DispatchQueue.main.async`) before delivering here.
 */
@MainActor
protocol LocationDriverDelegate: AnyObject {
  func locationDriver(_ driver: LocationDriver, didUpdate location: CLLocation)
  func locationDriver(_ driver: LocationDriver, didFailWithCode code: Int, message: String)
  /// The platform reported the device stationary (updates paused) or moving
  /// again (resumed). Maps to `MotionStateMachine.onPlatformStationary`.
  func locationDriver(_ driver: LocationDriver, didObservePlatformStationary isStationary: Bool)
}

/// `LocationEngine` is the Legacy conformer. It already exposes exactly this
/// surface over its shared `CLLocationManager`; the controller reaches those
/// methods through `LocationDriver` so the modern tier can substitute a driver.
extension LocationEngine: LocationDriver {}
