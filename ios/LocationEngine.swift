import CoreLocation
import CoreMotion
import Foundation

/**
 Wrapper over a single `CLLocationManager` plus `CMMotionActivityManager`.

 Dumb by design: starts/stops hardware and forwards observations. All policy
 lives in `MotionStateMachine`.
 */
final class LocationEngine: NSObject, CLLocationManagerDelegate {

  // @MainActor: the conformer (TrackingController) is main-actor-isolated.
  // CLLocationManager delivers its delegate callbacks on the thread its manager
  // was created on — here, the main thread — so the delegate methods below reach
  // the listener via `MainActor.assumeIsolated`, which is valid precisely because
  // that delivery is already on main.
  @MainActor
  protocol Listener: AnyObject {
    func onLocation(_ location: CLLocation)
    func onLocationError(code: Int, message: String)
    func onActivity(type: String, confidence: Int)
    func onRegionExit(identifier: String)
    func onRegionEnter(identifier: String)
    func onAuthorizationChange()
  }

  weak var listener: Listener?

  /// One manager for everything. Multiple CLLocationManagers in one process
  /// share the same underlying authorization and quietly fight over
  /// `allowsBackgroundLocationUpdates`.
  let manager = CLLocationManager()

  private let motionManager = CMMotionActivityManager()
  private var isUpdating = false
  private var singleFixHandlers: [@MainActor (CLLocation?) -> Void] = []
  private var singleFixTimer: Timer?

  override init() {
    super.init()
    manager.delegate = self
    // Pausing is ours to decide: iOS pauses without telling us when it resumes,
    // which strands tracking indefinitely. See Config.
    manager.pausesLocationUpdatesAutomatically = false
  }

  // MARK: - Authorization

  var authorizationStatus: CLAuthorizationStatus {
    manager.authorizationStatus
  }

  var hasAnyAuthorization: Bool {
    [.authorizedAlways, .authorizedWhenInUse].contains(manager.authorizationStatus)
  }

  var hasAlwaysAuthorization: Bool {
    manager.authorizationStatus == .authorizedAlways
  }

  func requestAuthorization(always: Bool) {
    // The upgrade prompt from WhenInUse to Always can only be presented once
    // per install. Asking for Always first, before the user has any context
    // for why, is the most common way to lose it permanently.
    if always, manager.authorizationStatus == .authorizedWhenInUse {
      manager.requestAlwaysAuthorization()
    } else if always, manager.authorizationStatus == .notDetermined {
      manager.requestAlwaysAuthorization()
    } else {
      manager.requestWhenInUseAuthorization()
    }
  }

  func requestTemporaryFullAccuracy(purposeKey: String, completion: @escaping (Int) -> Void) {
    guard manager.accuracyAuthorization == .reducedAccuracy else {
      return completion(0)  // already full
    }
    manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: purposeKey) { error in
      completion(error == nil ? 0 : 1)
    }
  }

  // MARK: - Continuous updates

  func startUpdates(config: Config, distanceFilter: Double) {
    guard hasAnyAuthorization else {
      MainActor.assumeIsolated {
        listener?.onLocationError(code: 1, message: "Location authorization not granted")
      }
      return
    }
    manager.desiredAccuracy = clAccuracy(for: config.desiredAccuracy)
    manager.distanceFilter = distanceFilter > 0 ? distanceFilter : kCLDistanceFilterNone
    manager.activityType = clActivityType(for: config.activityType)
    manager.pausesLocationUpdatesAutomatically = config.pausesLocationUpdatesAutomatically
    manager.showsBackgroundLocationIndicator = config.showsBackgroundLocationIndicator

    // Only legal with Always authorization, and only when the app declares the
    // `location` UIBackgroundMode. Setting it otherwise throws at runtime.
    if hasAlwaysAuthorization, Bundle.backgroundModesIncludeLocation {
      manager.allowsBackgroundLocationUpdates = true
    }

    manager.startUpdatingLocation()
    isUpdating = true
  }

  func stopUpdates() {
    guard isUpdating else { return }
    manager.stopUpdatingLocation()
    // Clear the flag so iOS stops reserving background execution for us (and
    // stops showing the location indicator).
    if manager.allowsBackgroundLocationUpdates {
      manager.allowsBackgroundLocationUpdates = false
    }
    isUpdating = false
  }

  /// Backstop that can wake a suspended app after ~500m of travel.
  func startSignificantChangeMonitoring() {
    guard CLLocationManager.significantLocationChangeMonitoringAvailable(),
          hasAlwaysAuthorization
    else { return }
    manager.startMonitoringSignificantLocationChanges()
  }

  func stopSignificantChangeMonitoring() {
    manager.stopMonitoringSignificantLocationChanges()
  }

  // MARK: - Single fix

  // completion is @MainActor: TrackingController's single-fix closure touches the
  // main-actor-isolated controller. Every call path below runs on the main thread
  // (CLLocationManager was created on main; the timeout Timer is scheduled on the
  // main run loop), so reaching it through `MainActor.assumeIsolated` is valid.
  func requestSingleFix(
    timeout: TimeInterval, completion: @escaping @MainActor (CLLocation?) -> Void
  ) {
    guard hasAnyAuthorization else {
      return MainActor.assumeIsolated { completion(nil) }
    }
    singleFixHandlers.append(completion)
    manager.requestLocation()

    singleFixTimer?.invalidate()
    singleFixTimer = Timer.scheduledTimer(withTimeInterval: timeout, repeats: false) { [weak self] _ in
      self?.flushSingleFix(nil)
    }
  }

  private func flushSingleFix(_ location: CLLocation?) {
    singleFixTimer?.invalidate()
    singleFixTimer = nil
    let handlers = singleFixHandlers
    singleFixHandlers.removeAll()
    MainActor.assumeIsolated { handlers.forEach { $0(location) } }
  }

  // MARK: - Activity

  func startActivityUpdates(config: Config) {
    guard !config.disableMotionActivityUpdates,
          CMMotionActivityManager.isActivityAvailable()
    else { return }
    motionManager.startActivityUpdates(to: .main) { [weak self] activity in
      guard let activity else { return }
      // Delivered to the .main queue, so the main-actor listener is reachable.
      MainActor.assumeIsolated {
        self?.listener?.onActivity(
          type: Self.activityName(activity),
          // CoreMotion gives a three-level confidence, unlike Android's 0-100.
          confidence: Self.confidenceValue(activity.confidence)
        )
      }
    }
  }

  func stopActivityUpdates() {
    motionManager.stopActivityUpdates()
  }

  // MARK: - CLLocationManagerDelegate

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    if !singleFixHandlers.isEmpty {
      flushSingleFix(locations.last)
      // `requestLocation` delivers exactly once; if continuous updates are also
      // running the same fix is legitimately interesting to the state machine.
      if !isUpdating { return }
    }
    // CLLocationManager delivers on the thread its manager was created on (main),
    // so the main-actor listener is reachable via assumeIsolated.
    MainActor.assumeIsolated { locations.forEach { listener?.onLocation($0) } }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    let code: Int
    switch (error as? CLError)?.code {
    case .denied: code = 1
    case .locationUnknown: code = 2
    default: code = 0
    }
    if !singleFixHandlers.isEmpty { flushSingleFix(nil) }
    MainActor.assumeIsolated {
      listener?.onLocationError(code: code, message: error.localizedDescription)
    }
  }

  func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
    MainActor.assumeIsolated { listener?.onRegionEnter(identifier: region.identifier) }
  }

  func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
    MainActor.assumeIsolated { listener?.onRegionExit(identifier: region.identifier) }
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    MainActor.assumeIsolated { listener?.onAuthorizationChange() }
  }

  // MARK: - Mapping

  private func clAccuracy(for desired: Int) -> CLLocationAccuracy {
    switch desired {
    case ..<(-1): return kCLLocationAccuracyBestForNavigation
    case -1: return kCLLocationAccuracyBest
    case 0...10: return kCLLocationAccuracyNearestTenMeters
    case 11...100: return kCLLocationAccuracyHundredMeters
    case 101...1000: return kCLLocationAccuracyKilometer
    default: return kCLLocationAccuracyThreeKilometers
    }
  }

  private func clActivityType(for name: String) -> CLActivityType {
    switch name {
    case "automotiveNavigation": return .automotiveNavigation
    case "fitness": return .fitness
    case "otherNavigation": return .otherNavigation
    case "airborne": return .airborne
    default: return .other
    }
  }

  static func activityName(_ activity: CMMotionActivity) -> String {
    if activity.automotive { return "in_vehicle" }
    if activity.cycling { return "on_bicycle" }
    if activity.running { return "running" }
    if activity.walking { return "walking" }
    if activity.stationary { return "still" }
    return "unknown"
  }

  static func confidenceValue(_ confidence: CMMotionActivityConfidence) -> Int {
    switch confidence {
    case .high: return 100
    case .medium: return 70
    case .low: return 30
    @unknown default: return 0
    }
  }
}

extension Bundle {
  /// Setting `allowsBackgroundLocationUpdates` without the matching
  /// UIBackgroundMode raises an exception, so check rather than assume. The
  /// config plugin writes this key; a hand-configured project may not have it.
  static var backgroundModesIncludeLocation: Bool {
    guard let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]
    else { return false }
    return modes.contains("location")
  }
}
