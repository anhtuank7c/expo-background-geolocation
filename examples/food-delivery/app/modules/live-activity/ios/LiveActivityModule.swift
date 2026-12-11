import ActivityKit
import ExpoModulesCore
import Foundation

/// Bridges the delivery Live Activity to JS. The driver app starts one when it
/// accepts an order, updates it as the driver moves (status, ETA, distance), and
/// ends it on delivery. Everything is guarded by `#available(iOS 16.2, *)`; on
/// older iOS the functions are no-ops (JS treats "not supported" as off).
public class LiveActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LiveActivity")

    Function("isSupported") { () -> Bool in
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    Function("start") {
      (orderTitle: String, status: String, etaSeconds: Double, distanceText: String, moving: Bool) -> String? in
      guard #available(iOS 16.2, *) else { return nil }
      let attributes = DeliveryActivityAttributes(orderTitle: orderTitle)
      let state = DeliveryActivityAttributes.ContentState(
        status: status,
        etaDate: Date().addingTimeInterval(etaSeconds),
        distanceText: distanceText,
        moving: moving
      )
      do {
        let activity = try Activity.request(
          attributes: attributes,
          content: ActivityContent(state: state, staleDate: nil)
        )
        return activity.id
      } catch {
        return nil
      }
    }

    AsyncFunction("update") {
      (id: String, status: String, etaSeconds: Double, distanceText: String, moving: Bool) in
      guard #available(iOS 16.2, *) else { return }
      let state = DeliveryActivityAttributes.ContentState(
        status: status,
        etaDate: Date().addingTimeInterval(etaSeconds),
        distanceText: distanceText,
        moving: moving
      )
      for activity in Activity<DeliveryActivityAttributes>.activities where activity.id == id {
        await activity.update(ActivityContent(state: state, staleDate: nil))
      }
    }

    AsyncFunction("end") { (id: String) in
      guard #available(iOS 16.2, *) else { return }
      for activity in Activity<DeliveryActivityAttributes>.activities where activity.id == id {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }

    AsyncFunction("endAll") {
      guard #available(iOS 16.2, *) else { return }
      for activity in Activity<DeliveryActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
  }
}
