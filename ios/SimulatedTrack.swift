import Foundation

/**
 The geometry behind the location simulator (see `SimulatedLocationDriver`).

 Pure — no CoreLocation — so the interpolation and bearing maths are testable and
 identical to the Kotlin twin (`SimulatedTrack.kt`). It turns a polyline plus a
 travelled distance into a position and heading, which is all the timer in
 `SimulatedLocationDriver` needs. Keep the two line-for-line comparable.
 */
struct SimulatedTrack {

  struct Point {
    let latitude: Double
    let longitude: Double
  }

  struct Sample {
    let latitude: Double
    let longitude: Double
    let bearing: Double
    /// Metres per second for the segment, set only by `sample(atTime:)`.
    var speed: Double = 0
  }

  private let pts: [Point]
  /// Cumulative distance to the start of each point, in metres.
  private let cumulative: [Double]
  /// Total route length in metres.
  let totalLength: Double
  /// Cumulative milliseconds from the first point, when every point had a
  /// recorded time (GPX `<time>`); nil disables time-based sampling.
  private let cumulativeTime: [Int64]?
  /// Total recorded duration in ms, or 0 when times are absent.
  var totalDuration: Int64 { cumulativeTime?.last ?? 0 }

  init(points: [Point], times: [Int64]? = nil) {
    let pts = points.isEmpty ? [Point(latitude: 0, longitude: 0)] : points
    self.pts = pts
    var cumulative = [Double](repeating: 0, count: pts.count)
    var sum = 0.0
    for i in 1..<pts.count {
      sum += Self.distanceMetres(pts[i - 1], pts[i])
      cumulative[i] = sum
    }
    self.cumulative = cumulative
    self.totalLength = sum
    if let times, times.count == pts.count, pts.count > 1 {
      let base = times[0]
      self.cumulativeTime = times.map { max($0 - base, 0) }
    } else {
      self.cumulativeTime = nil
    }
  }

  /// Position and heading at `distanceMetres` travelled from the start, clamped
  /// to `[0, totalLength]`. Heading is the great-circle bearing of the segment
  /// the point falls on.
  func sample(at distanceMetres: Double) -> Sample {
    if pts.count == 1 || totalLength <= 0 {
      return Sample(latitude: pts[0].latitude, longitude: pts[0].longitude, bearing: 0)
    }
    let d = min(max(distanceMetres, 0), totalLength)
    var i = 1
    while i < pts.count && cumulative[i] < d { i += 1 }
    if i >= pts.count { i = pts.count - 1 }
    let a = pts[i - 1]
    let b = pts[i]
    let segStart = cumulative[i - 1]
    let segLen = cumulative[i] - segStart
    let f = segLen > 0 ? (d - segStart) / segLen : 0
    // Linear interpolation in lat/lng is accurate to well under a metre over the
    // short segments a route is made of, and keeps this testable.
    let lat = a.latitude + (b.latitude - a.latitude) * f
    let lng = a.longitude + (b.longitude - a.longitude) * f
    return Sample(latitude: lat, longitude: lng, bearing: Self.bearing(a, b))
  }

  /// Position, heading and instantaneous speed at `elapsedMs` into the recorded
  /// timeline, clamped to `[0, totalDuration]`. Interpolates within the segment
  /// whose recorded time span contains `elapsedMs`; the speed is that segment's
  /// length over its recorded duration, so the pace varies as it did when
  /// recorded. Falls back to the first point when no times were supplied.
  func sample(atTime elapsedMs: Int64) -> Sample {
    guard let ct = cumulativeTime, pts.count > 1, totalDuration > 0 else {
      return Sample(latitude: pts[0].latitude, longitude: pts[0].longitude, bearing: 0, speed: 0)
    }
    let t = min(max(elapsedMs, 0), totalDuration)
    var i = 1
    while i < pts.count && ct[i] < t { i += 1 }
    if i >= pts.count { i = pts.count - 1 }
    let a = pts[i - 1]
    let b = pts[i]
    let segStart = ct[i - 1]
    let segDur = ct[i] - segStart
    let f = segDur > 0 ? Double(t - segStart) / Double(segDur) : 0
    let lat = a.latitude + (b.latitude - a.latitude) * f
    let lng = a.longitude + (b.longitude - a.longitude) * f
    let segLen = cumulative[i] - cumulative[i - 1]
    let speed = segDur > 0 ? segLen / (Double(segDur) / 1000.0) : 0
    return Sample(latitude: lat, longitude: lng, bearing: Self.bearing(a, b), speed: speed)
  }

  private static func distanceMetres(_ a: Point, _ b: Point) -> Double {
    let dLat = (b.latitude - a.latitude) * .pi / 180
    let dLon = (b.longitude - a.longitude) * .pi / 180
    let sinLat = sin(dLat / 2)
    let sinLon = sin(dLon / 2)
    let h =
      sinLat * sinLat
      + cos(a.latitude * .pi / 180) * cos(b.latitude * .pi / 180) * sinLon * sinLon
    return EARTH_RADIUS_M * 2 * atan2(sqrt(h), sqrt(1 - h))
  }

  private static func bearing(_ a: Point, _ b: Point) -> Double {
    let lat1 = a.latitude * .pi / 180
    let lat2 = b.latitude * .pi / 180
    let dLon = (b.longitude - a.longitude) * .pi / 180
    let y = sin(dLon) * cos(lat2)
    let x = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLon)
    let deg = atan2(y, x) * 180 / .pi
    return (deg + 360).truncatingRemainder(dividingBy: 360)
  }

  private static let EARTH_RADIUS_M = 6_371_000.0
}
