import ActivityKit
import Foundation

// The Live Activity's data schema: static `attributes` + dynamic `ContentState`.
//
// IMPORTANT: this type must stay identical (name + Codable shape) to the copy in
// `modules/live-activity/ios/DeliveryActivityAttributes.swift`. ActivityKit bridges
// the app process (which calls Activity.request/update) and this widget-extension
// process by the attributes' type name and its Codable layout — if they drift, the
// Live Activity silently fails to render or update.
struct DeliveryActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    /// Human-readable order stage, e.g. "On the way".
    var status: String
    /// Absolute arrival time; rendered with `.timer` so it counts down on its own
    /// between updates, which keeps the activity lively without constant pushes.
    var etaDate: Date
    /// e.g. "320 m away".
    var distanceText: String
    /// Whether the driver is currently moving.
    var moving: Bool
  }

  /// Static for the life of the activity, e.g. "Delivery #1a2b".
  var orderTitle: String
}
