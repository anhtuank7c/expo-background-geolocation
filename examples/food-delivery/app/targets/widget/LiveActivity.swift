import ActivityKit
import SwiftUI
import WidgetKit

/// The delivery Live Activity: a Lock Screen / banner presentation plus the three
/// Dynamic Island presentations (expanded, compact, minimal). The ETA renders with
/// SwiftUI's `.timer` style so it counts down smoothly between `Activity.update`s.
struct DeliveryLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: DeliveryActivityAttributes.self) { context in
      // Lock Screen / banner.
      HStack(spacing: 12) {
        Image(systemName: context.state.moving ? "bicycle" : "pause.circle.fill")
          .font(.title)
          .foregroundStyle(.green)
        VStack(alignment: .leading, spacing: 2) {
          Text(context.attributes.orderTitle).font(.headline)
          Text(context.state.status).font(.subheadline).foregroundStyle(.secondary)
          Text(context.state.distanceText).font(.caption).foregroundStyle(.secondary)
        }
        Spacer()
        VStack(alignment: .trailing, spacing: 2) {
          Text(context.state.etaDate, style: .timer)
            .font(.title2).monospacedDigit().foregroundStyle(.green)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: 76)
          Text("ETA").font(.caption2).foregroundStyle(.secondary)
        }
      }
      .padding()
      .activityBackgroundTint(Color.black.opacity(0.55))
      .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Label {
            Text(context.state.status).font(.caption).lineLimit(1)
          } icon: {
            Image(systemName: "bicycle").foregroundStyle(.green)
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(context.state.etaDate, style: .timer)
            .monospacedDigit().foregroundStyle(.green)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: 64)
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(context.state.distanceText).font(.caption).foregroundStyle(.secondary)
        }
      } compactLeading: {
        Image(systemName: "bicycle").foregroundStyle(.green)
      } compactTrailing: {
        Text(context.state.etaDate, style: .timer)
          .monospacedDigit().foregroundStyle(.green).frame(maxWidth: 48)
      } minimal: {
        Image(systemName: "bicycle").foregroundStyle(.green)
      }
    }
  }
}
