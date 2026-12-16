import CoreLocation
import Foundation

/**
 The region-monitoring surface `TrackingController` drives, abstracted from the
 monitoring API behind it — the region half of the M1 tiering seam (see
 `LocationDriver`).

 - **Legacy (iOS 16.4–):** `GeofenceEngine`, over `CLCircularRegion` monitoring
   on the shared `CLLocationManager`. The conformance is below.
 - **Modern (iOS 17+, slice 2b):** `CLMonitorRegionMonitor`, over `CLMonitor`.

 Boundary events (`ENTER`/`EXIT`) are delivered out of band, not through this
 protocol: the Legacy monitor delivers them through the shared
 `CLLocationManagerDelegate` (routed by `LocationEngine.Listener` →
 `TrackingController.onRegionEnter/onRegionExit`), while the modern monitor
 delivers from its own `CLMonitor.events` stream through
 `RegionMonitorDelegate`. `TrackingController` routes both to the same handlers.
 */
protocol RegionMonitor: AnyObject {
  /// Replace the internal stationary region (the one the state machine arms
  /// when it goes `stationary`).
  func setStationaryRegion(latitude: Double, longitude: Double, radius: Double)
  func clearStationaryRegion()

  /// Monitor this set of user geofences (subject to the platform's region cap).
  func sync(_ records: [GeofenceRecord])
  func remove(identifiers: [String])
  /// Remove every user geofence, leaving the stationary region intact.
  func removeAll()
  /// Release the monitor entirely: remove every monitored region (user fences,
  /// the stationary region, and anything a prior process left in the platform's
  /// durable store) and drop the underlying monitor and its event subscription.
  ///
  /// Distinct from `removeAll()` because on the modern tier a `CLMonitor` is a
  /// durable, named CoreLocation registration whose live `events` subscription
  /// keeps the app registered as a background-location client — which relaunches
  /// a force-quit app and lights the location indicator even with zero
  /// conditions. `stop()` must use this, not `removeAll()`, so the indicator
  /// goes dark and iOS stops relaunching us once tracking is off.
  func teardown()
}

/**
 Boundary-event sink for the modern (`CLMonitor`) monitor. The Legacy monitor
 does not use it — its events arrive on `LocationEngine.Listener` instead — so
 this exists only for the out-of-band `CLMonitor.events` stream. Calls land on
 the main queue. `identifier` may be `GeofenceEngine.stationaryIdentifier`; the
 delegate routes that to stop detection and anything else to a user geofence,
 exactly as `TrackingController.onRegionEnter/onRegionExit` already do. The
 conformer (`TrackingController`) is `@MainActor`, so this protocol is too — the
 `CLMonitor.events` stream is consumed off-actor and hopped to the main queue
 before delivery here.
 */
@MainActor
protocol RegionMonitorDelegate: AnyObject {
  func regionMonitor(_ monitor: RegionMonitor, didEnter identifier: String)
  func regionMonitor(_ monitor: RegionMonitor, didExit identifier: String)
}

/// `GeofenceEngine` is the Legacy conformer; it already exposes exactly this
/// surface over `CLCircularRegion`.
extension GeofenceEngine: RegionMonitor {}
