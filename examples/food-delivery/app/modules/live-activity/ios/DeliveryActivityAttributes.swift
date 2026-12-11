import ActivityKit
import Foundation

// MUST stay identical (type name + Codable shape) to the copy in
// `targets/widget/Attributes.swift`. ActivityKit bridges this app process and the
// widget-extension process by the attributes' type name and Codable layout; if the
// two drift, the Live Activity silently fails to render or update. See that file
// for field docs.
struct DeliveryActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var status: String
    var etaDate: Date
    var distanceText: String
    var moving: Bool
  }

  var orderTitle: String
}
