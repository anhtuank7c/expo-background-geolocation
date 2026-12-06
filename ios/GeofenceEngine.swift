import CoreLocation
import Foundation

/**
 Region monitoring: the internal stationary region plus the public geofence API.

 iOS caps an app at **20** simultaneously monitored regions — far tighter than
 Android's 100 — and one slot is reserved for the stationary region. Any serious
 geofence set therefore needs paging: monitor the nearest N and re-evaluate as
 the device moves. That is not implemented yet; see the TODO in `sync`.
 */
final class GeofenceEngine {

  static let stationaryIdentifier = "__expo_bg_geo_stationary__"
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
    // TODO(paging): with more than 19 records, monitor only the nearest 19 and
    // re-sync on each motionchange, emitting `geofenceschange` with the on/off
    // split. Until then extra geofences are simply not monitored — which is
    // worth a warning rather than silence.
    let monitorable = Array(records.prefix(Self.maxMonitoredRegions - 1))
    if records.count > monitorable.count {
      NSLog(
        "[ExpoBgGeo] %d geofences requested but iOS monitors at most %d; %d are not active.",
        records.count, Self.maxMonitoredRegions - 1, records.count - monitorable.count
      )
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
}
