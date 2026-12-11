import SwiftUI
import WidgetKit

// The widget extension's entry point. This target hosts only the delivery Live
// Activity (no home-screen widget), so the bundle contains just that one widget.
@main
struct DeliveryActivityWidgetBundle: WidgetBundle {
  var body: some Widget {
    DeliveryLiveActivity()
  }
}
