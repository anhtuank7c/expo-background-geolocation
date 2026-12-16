import ExpoModulesCore
import Foundation

/**
 Catches the case where iOS launches the app directly into the background for a
 location or region event.

 Without this, `TrackingController` is not constructed until the JS bundle loads
 and the module is created — which on a background relaunch may be seconds
 later, or never if the app is killed first. The CoreLocation event is then lost.

 Registered automatically via `expo-module.config.json` → `appDelegateSubscribers`.
 */
public class BackgroundGeolocationAppDelegate: ExpoAppDelegateSubscriber {

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // The presence of this key means we were launched *because of* a location
    // event. Spin the controller up now so the event is handled.
    let relaunchedForLocation = launchOptions?[.location] != nil
    if relaunchedForLocation {
      TrackingController.shared.initializeIfNeeded(relaunchedForLocation: true)
    } else if Config.isEnabled {
      // A normal launch while tracking was active: resume promptly rather than
      // waiting on the JS bundle.
      TrackingController.shared.initializeIfNeeded()
    }
    return true
  }
}
