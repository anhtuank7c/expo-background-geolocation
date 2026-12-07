import ActivityKit
import SwiftUI
import WidgetKit

/**
 The Live Activity UI: lock-screen banner + Dynamic Island. Lives in the Widget
 Extension target. `context.state` is the `ContentState` you push as the driver
 moves; WidgetKit re-renders on each update.
 */
struct DeliveryLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: DeliveryAttributes.self) { context in
      // Lock-screen / banner presentation.
      HStack {
        VStack(alignment: .leading) {
          Text("Order on the way").font(.headline)
          Text(context.attributes.restaurantName).font(.subheadline).foregroundStyle(.secondary)
        }
        Spacer()
        VStack(alignment: .trailing) {
          Text("\(context.state.etaMinutes) min").font(.title2).bold()
          Text("\(context.state.remainingMetres) m").font(.caption).foregroundStyle(.secondary)
        }
      }
      .padding()
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Label("\(context.state.etaMinutes) min", systemImage: "bicycle")
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text("\(context.state.remainingMetres) m")
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(context.state.isMoving ? "Driver is on the move" : "Driver stopped")
            .font(.caption)
        }
      } compactLeading: {
        Image(systemName: "bicycle")
      } compactTrailing: {
        Text("\(context.state.etaMinutes)m")
      } minimal: {
        Image(systemName: "bicycle")
      }
    }
  }
}
