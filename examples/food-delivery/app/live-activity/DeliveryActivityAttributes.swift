import ActivityKit
import Foundation

/**
 Live Activity data model for a delivery. The static `DeliveryAttributes`
 identify the order; the nested `ContentState` is the part that updates as the
 driver moves (ETA + remaining distance) and is what you push from JS/native.

 Drop this file into a Widget Extension target (see this folder's README). The
 extension and the app must share this type, so add it to both targets.
 */
struct DeliveryAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var etaMinutes: Int
    var remainingMetres: Int
    var isMoving: Bool
  }

  // Fixed for the lifetime of the Activity.
  var orderId: String
  var restaurantName: String
}
