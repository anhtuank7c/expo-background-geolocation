import Foundation

/**
 Pure geofence paging ("infinite geofencing"): decides which of an unbounded
 geofence set the OS should actually monitor, given its hard cap.

 Both platforms cap monitored regions (Android 100, iOS 20). When the app holds
 more geofences than fit, we monitor the N nearest to the device plus one large
 "proximity" fence enclosing them; exiting that proximity fence is the signal to
 re-page to the new nearest N. This is that algorithm, with zero platform APIs so
 it is unit-testable — the twin of `GeofencePager.kt`. Keep them in step.
 */
enum GeofencePager {

  private static let earthRadius = 6_371_000.0

  /// Floor for the proximity radius so a tight far-away cluster still re-pages sanely.
  static let minProximityRadius = 150.0

  /// The enclosing re-page fence: leaving it re-runs the pager.
  struct Proximity: Equatable {
    let latitude: Double
    let longitude: Double
    let radius: Double
  }

  struct Plan {
    /// The user geofences the OS should monitor this round (nearest first).
    let monitored: [GeofenceRecord]
    /// The enclosing re-page fence, or nil when every geofence fits the cap.
    let proximity: Proximity?
    /// Geofences newly monitored since `previouslyMonitored` (for geofenceschange).
    let turnedOn: [GeofenceRecord]
    /// Identifiers no longer monitored since `previouslyMonitored`.
    let turnedOff: [String]
  }

  /// - Parameter capacity: user-fence slots available *when a proximity fence is
  ///   also monitored* — the platform cap minus the stationary slot minus the
  ///   proximity slot. The "everything fits" threshold is therefore
  ///   `capacity + 1` (no proximity slot needed). Must be >= 1.
  /// - Parameter previouslyMonitored: the identifiers the OS was monitoring before
  ///   this plan, to compute the on/off split. Pass an empty set on a cold start.
  static func plan(
    all: [GeofenceRecord],
    currentLatitude: Double,
    currentLongitude: Double,
    capacity: Int,
    previouslyMonitored: Set<String>
  ) -> Plan {
    let monitored: [GeofenceRecord]
    let proximity: Proximity?

    if all.count <= capacity + 1 {
      // Fits even reserving only the stationary slot: monitor everything, no
      // proximity fence, so there is nothing to re-page against.
      monitored = all
      proximity = nil
    } else {
      let sorted = all.sorted {
        distanceMetres(currentLatitude, currentLongitude, $0.latitude, $0.longitude)
          < distanceMetres(currentLatitude, currentLongitude, $1.latitude, $1.longitude)
      }
      monitored = Array(sorted.prefix(capacity))
      // Re-page before the nearest *unmonitored* fence could be entered: the
      // proximity radius is the distance to that fence's near edge, floored so a
      // distant tight cluster does not yield a tiny fence.
      let nearestUnmonitored = sorted[capacity]
      let edge = distanceMetres(
        currentLatitude, currentLongitude,
        nearestUnmonitored.latitude, nearestUnmonitored.longitude
      ) - nearestUnmonitored.radius
      proximity = Proximity(
        latitude: currentLatitude,
        longitude: currentLongitude,
        radius: max(minProximityRadius, edge)
      )
    }

    let monitoredIds = Set(monitored.map(\.identifier))
    return Plan(
      monitored: monitored,
      proximity: proximity,
      turnedOn: monitored.filter { !previouslyMonitored.contains($0.identifier) },
      turnedOff: Array(previouslyMonitored.subtracting(monitoredIds))
    )
  }

  /// No current fix yet: monitor everything if it fits, otherwise a best-effort
  /// prefix with no proximity fence (we cannot rank by distance without a
  /// centre). The caller re-pages once the first fix lands.
  static func planWithoutLocation(
    all: [GeofenceRecord],
    capacity: Int,
    previouslyMonitored: Set<String>
  ) -> Plan {
    let monitored = Array(all.prefix(capacity + 1))
    let monitoredIds = Set(monitored.map(\.identifier))
    return Plan(
      monitored: monitored,
      proximity: nil,
      turnedOn: monitored.filter { !previouslyMonitored.contains($0.identifier) },
      turnedOff: Array(previouslyMonitored.subtracting(monitoredIds))
    )
  }

  private static func distanceMetres(
    _ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double
  ) -> Double {
    let dLat = (lat2 - lat1) * .pi / 180
    let dLon = (lon2 - lon1) * .pi / 180
    let sinLat = sin(dLat / 2)
    let sinLon = sin(dLon / 2)
    let a = sinLat * sinLat + cos(lat1 * .pi / 180) * cos(lat2 * .pi / 180) * sinLon * sinLon
    return earthRadius * 2 * atan2(sqrt(a), sqrt(1 - a))
  }
}
