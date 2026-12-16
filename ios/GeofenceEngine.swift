import CoreLocation
import Foundation

/**
 Region monitoring: the internal stationary region plus the public geofence API.

 iOS caps an app at **20** simultaneously monitored regions — far tighter than
 Android's 100 — and one slot is reserved for the stationary region. Any serious
 geofence set therefore needs paging: `TrackingController.repageGeofences`
 monitors the nearest N plus a proximity fence and re-pages as the device moves,
 the decision made by the pure `GeofencePager`. This engine stays dumb: `sync`
 monitors exactly what it is handed (reconciling against it), capped as a safety
 net at `maxMonitoredRegions - 1`.
 */
final class GeofenceEngine {

  static let stationaryIdentifier = "__expo_bg_geo_stationary__"
  /// The enclosing "proximity" fence of the paging algorithm; exiting it
  /// re-pages. Reserved id, never a user geofence. See GeofencePager.
  static let proximityIdentifier = "__expo_bg_geo_proximity__"
  static let maxMonitoredRegions = 20

  private let manager: CLLocationManager

  init(manager: CLLocationManager) {
    self.manager = manager
  }

  // MARK: - Stationary region

  func setStationaryRegion(latitude: Double, longitude: Double, radius: Double) {
    clearStationaryRegion()
    // iOS silently clamps radius to `maximumRegionMonitoringDistance`; clamping
    // here keeps the reported config honest.
    let clamped = min(radius, manager.maximumRegionMonitoringDistance)
    let region = CLCircularRegion(
      center: CLLocationCoordinate2D(latitude: latitude, longitude: longitude),
      radius: clamped,
      identifier: Self.stationaryIdentifier
    )
    region.notifyOnEntry = false
    region.notifyOnExit = true
    manager.startMonitoring(for: region)
  }

  func clearStationaryRegion() {
    for region in manager.monitoredRegions where region.identifier == Self.stationaryIdentifier {
      manager.stopMonitoring(for: region)
    }
  }

  // MARK: - User geofences

  func sync(_ records: [GeofenceRecord]) {
    // Full reconcile: monitor exactly `records` (plus the untouched stationary
    // region). Paging decides the subset upstream (GeofencePager); this is the
    // safety net cap. Reconciling here — rather than only adding — keeps the
    // legacy tier in step with the iOS 17 CLMonitor tier, which also reconciles,
    // so TrackingController can drive both with one sync(full) call.
    let monitorable = Array(records.prefix(Self.maxMonitoredRegions - 1))
    if records.count > monitorable.count {
      NSLog(
        "[ExpoBgGeo] %d geofences requested but iOS monitors at most %d; %d are not active.",
        records.count, Self.maxMonitoredRegions - 1, records.count - monitorable.count
      )
    }
    // Drop regions no longer requested (never the stationary region). Re-adding
    // an already-monitored region below does not re-fire its boundary event.
    let keep = Set(monitorable.map(\.identifier))
    for region in manager.monitoredRegions
    where region.identifier != Self.stationaryIdentifier && !keep.contains(region.identifier) {
      manager.stopMonitoring(for: region)
    }
    for record in monitorable {
      let region = CLCircularRegion(
        center: CLLocationCoordinate2D(
          latitude: record.latitude, longitude: record.longitude
        ),
        radius: min(record.radius, manager.maximumRegionMonitoringDistance),
        identifier: record.identifier
      )
      region.notifyOnEntry = record.notifyOnEntry
      region.notifyOnExit = record.notifyOnExit
      manager.startMonitoring(for: region)
    }
  }

  func remove(identifiers: [String]) {
    let targets = Set(identifiers)
    for region in manager.monitoredRegions where targets.contains(region.identifier) {
      manager.stopMonitoring(for: region)
    }
  }

  func removeAll() {
    for region in manager.monitoredRegions
    where region.identifier != Self.stationaryIdentifier {
      manager.stopMonitoring(for: region)
    }
  }

  func teardown() {
    // Legacy tier: stop monitoring EVERY region, stationary included. Unlike
    // removeAll() there is nothing to keep — the session is over. CLCircularRegion
    // monitoring survives termination, so leaving any region here would keep iOS
    // relaunching the app and the indicator lit after stop().
    for region in manager.monitoredRegions {
      manager.stopMonitoring(for: region)
    }
  }
}
