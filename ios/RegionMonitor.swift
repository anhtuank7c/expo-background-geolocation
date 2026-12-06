import CoreLocation
import Foundation

/**
 The region-monitoring surface `TrackingController` drives, abstracted from the
 monitoring API behind it — the region half of the M1 tiering seam (see
 `LocationDriver`).

 - **Legacy (iOS 16.4–):** `GeofenceEngine`, over `CLCircularRegion` monitoring
   on the shared `CLLocationManager`. The conformance is below.
 - **Modern (iOS 17+, slice 2):** a `CLMonitor`-backed conformer. `CLMonitor`
   gotchas to respect there: the 20-region cap with `unmonitored` events past
   it; one long-lived named monitor (recreating the same name too soon crashes);
   subscribe to `CLMonitor.events` exactly once; expect minutes of latency.

 Boundary events (`ENTER`/`EXIT`) are delivered out of band, not through this
 protocol: the Legacy monitor delivers them through the shared
 `CLLocationManagerDelegate` (routed by `LocationEngine.Listener` →
 `TrackingController.onRegionEnter/onRegionExit`), while the modern monitor will
 deliver from its own `CLMonitor.events` stream. That delivery seam lands in
 slice 2 with the implementation that needs it.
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
}

/// `GeofenceEngine` is the Legacy conformer; it already exposes exactly this
/// surface over `CLCircularRegion`.
extension GeofenceEngine: RegionMonitor {}
