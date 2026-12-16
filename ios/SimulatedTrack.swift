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
  }

  private let pts: [Point]
  /// Cumulative distance to the start of each point, in metres.
  private let cumulative: [Double]
  /// Total route length in metres.
  let totalLength: Double

  init(points: [Point]) {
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
