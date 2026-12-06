import CoreLocation
import Foundation
import UIKit

/**
 Process-wide orchestrator. The iOS twin of `TrackingController.kt`.

 A singleton rather than state on the Expo module, because CoreLocation can
 relaunch the app straight into the background for a region event: the module
 may be constructed long after tracking has already resumed, or never.
 */
final class TrackingController: NSObject, LocationEngine.Listener {

  static let shared = TrackingController()

  /// Set while a React context exists. Nil in a background relaunch.
  var eventSink: ((String, [String: Any]) -> Void)?

  private(set) var config = Config.load()

  private let locationEngine = LocationEngine()
  private lazy var geofenceEngine = GeofenceEngine(manager: locationEngine.manager)

  // The tiering seam (roadmap M1). Effect application drives location and region
  // work through these protocols, never the concrete engines, so slice 2 can
  // assign a LiveUpdatesDriver / CLMonitor-backed monitor here behind
  // `#available` without touching `apply(_:)`. On iOS 16.4– both point at the
  // CLLocationManager-backed engines above. `locationEngine` / `geofenceEngine`
  // stay for the host concerns the protocols deliberately exclude: the shared
  // manager, authorization, activity updates and boundary-event delivery.
  private lazy var locationDriver: LocationDriver = locationEngine
  private lazy var regionMonitor: RegionMonitor = geofenceEngine

  private lazy var machine = MotionStateMachine(config: config)
  private let store = LocationStore.shared

  private var ticker: Timer?
  private var initialized = false

  /// Last fix seen, so an activitychange audit row can be anchored while stationary.
  private var lastLocation: CLLocation?

  private override init() {
    super.init()
  }

  // MARK: - Setup

  func initializeIfNeeded() {
    guard !initialized else { return }
    initialized = true
    locationEngine.listener = self
    machine.restore(
      state: MotionStateMachine.State(rawValue: Config.motionState) ?? .stopped,
      odometer: Config.odometer
    )
    UIDevice.current.isBatteryMonitoringEnabled = true
    log("initialized; restored state=\(machine.state.rawValue) odometer=\(machine.odometer)")

    // If a previous session was tracking and iOS relaunched us, resume without
    // waiting for JS to call start().
    if Config.isEnabled, machine.state != .stopped {
      resumeAfterRelaunch()
    }
  }

  private func resumeAfterRelaunch() {
    log("resuming after relaunch in state \(machine.state.rawValue)")
    switch machine.state {
    case .moving:
      apply(machine.start())
    case .stationary:
      // The region survives relaunch in CoreLocation's own store, but
      // re-registering is cheap and guards against it having been evicted.
      locationDriver.startSignificantChangeMonitoring()
    case .stopped:
      break
    }
    locationEngine.startActivityUpdates(config: config)
    regionMonitor.sync(store.geofences())
  }

  // MARK: - Control surface

  @discardableResult
  func applyConfig(_ patch: [String: Any]) -> Config {
    if patch["reset"] as? Bool == true {
      var cleaned = patch
      cleaned.removeValue(forKey: "reset")
      config = Config().merged(with: cleaned)
    } else {
      config = config.merged(with: patch)
    }
    config.save()
    machine.update(config: config)
    return config
  }

  @discardableResult
  func resetConfig(_ patch: [String: Any]) -> Config {
    Config.clear()
    config = Config().merged(with: patch)
    config.save()
    machine.update(config: config)
    return config
  }

  func start(trackingMode: Int = 1) {
    Config.isEnabled = true
    Config.trackingMode = trackingMode

    guard locationEngine.hasAnyAuthorization else {
      emit("locationerror", ["code": 1, "message": "Location authorization not granted"])
      return
    }

    if trackingMode == 1 {
      apply(machine.start())
      locationEngine.startActivityUpdates(config: config)
      startTicker()
    }
    locationDriver.startSignificantChangeMonitoring()
    regionMonitor.sync(store.geofences())
    emit("enabledchange", ["enabled": true])
  }

  func stop() {
    Config.isEnabled = false
    apply(machine.stop())
    locationEngine.stopActivityUpdates()
    locationDriver.stopSignificantChangeMonitoring()
    regionMonitor.removeAll()
    stopTicker()
    persistState()
    emit("enabledchange", ["enabled": false])
  }

  func changePace(_ isMoving: Bool) {
    apply(machine.changePace(isMoving: isMoving))
  }

  func state() -> [String: Any] {
    var out = config.dictionaryRepresentation ?? [:]
    out["enabled"] = Config.isEnabled
    out["trackingMode"] = Config.trackingMode
    out["motionState"] = machine.state.rawValue
    out["odometer"] = machine.odometer
    out["pendingCount"] = store.count()
    return out
  }

  var odometer: Double { machine.odometer }

  @discardableResult
  func setOdometer(_ value: Double) -> Double {
    machine.setOdometer(value)
    Config.odometer = value
    return value
  }

  var locations: LocationStore { store }
  var geofences: GeofenceEngine { geofenceEngine }
  var engine: LocationEngine { locationEngine }

  func requestSingleFix(
    timeout: TimeInterval, persist: Bool, completion: @escaping (LocationRecord?) -> Void
  ) {
    locationDriver.requestSingleFix(timeout: timeout) { [weak self] location in
      guard let self, let location else { return completion(nil) }
      var record = self.record(from: MotionStateMachine.Fix(from: location), isMoving: false)
      record.isSample = !persist
      if persist {
        self.store.insert(record)
        self.store.prune(config: self.config)
        self.maybeSync()
      }
      completion(record)
    }
  }

  func providerState() -> [String: Any] {
    let status: Int
    switch locationEngine.authorizationStatus {
    case .notDetermined: status = 0
    case .restricted: status = 1
    case .denied: status = 2
    case .authorizedAlways: status = 3
    case .authorizedWhenInUse: status = 4
    @unknown default: status = 0
    }
    return [
      "enabled": CLLocationManager.locationServicesEnabled(),
      "gps": CLLocationManager.locationServicesEnabled(),
      "network": CLLocationManager.locationServicesEnabled(),
      "status": status,
      "accuracyAuthorization":
        locationEngine.manager.accuracyAuthorization == .fullAccuracy ? 0 : 1,
    ]
  }

  func syncNow(completion: (([LocationRecord]) -> Void)? = nil) {
    let queued = store.query()
    SyncService.shared.sync(
      config: config,
      onHttp: { [weak self] success, status, text in
        self?.emit(
          "http", ["success": success, "status": status, "responseText": text]
        )
      },
      completion: { completion?(queued) }
    )
  }

  // MARK: - LocationEngine.Listener

  func onLocation(_ location: CLLocation) {
    // Kept so an activitychange arriving while stationary (no fresh fix) can be
    // persisted as an audit row anchored to the last known position.
    lastLocation = location
    apply(machine.onLocation(MotionStateMachine.Fix(from: location)))
  }

  func onLocationError(code: Int, message: String) {
    emit("locationerror", ["code": code, "message": message])
  }

  func onActivity(type: String, confidence: Int) {
    emit("activitychange", ["type": type, "confidence": confidence])
    // Persist an audit row so the activity timeline survives without JS — an
    // activity-triggered wake leaves a trace a geofence-triggered one does not.
    // Anchored to the last known fix; skipped if we have never had one.
    if Config.isEnabled, let loc = lastLocation {
      var rec = record(from: MotionStateMachine.Fix(from: loc), isMoving: machine.state == .moving)
      rec.event = "activitychange"
      rec.activityType = type
      rec.activityConfidence = confidence
      store.insert(rec)
      store.prune(config: config)
      maybeSync()
    }
    apply(machine.onActivityChange(type: type, confidence: confidence))
  }

  func onRegionExit(identifier: String) {
    if identifier == GeofenceEngine.stationaryIdentifier {
      apply(machine.onStationaryExit(fix: nil))
    } else {
      handleUserGeofence(identifier: identifier, action: "EXIT")
    }
  }

  func onRegionEnter(identifier: String) {
    guard identifier != GeofenceEngine.stationaryIdentifier else { return }
    handleUserGeofence(identifier: identifier, action: "ENTER")
  }

  func onAuthorizationChange() {
    emit("providerchange", providerState())
  }

  private func handleUserGeofence(identifier: String, action: String) {
    guard let geofence = store.geofence(identifier: identifier) else { return }
    requestSingleFix(timeout: 10, persist: false) { [weak self] fix in
      guard let self else { return }
      var record = fix
      record?.geofenceIdentifier = identifier
      record?.geofenceAction = action
      record?.event = "geofence"
      if let record {
        self.store.insert(record)
        self.store.prune(config: self.config)
        self.maybeSync()
      }
      self.emit(
        "geofence",
        [
          "identifier": identifier,
          "action": action,
          "location": record.map(Serialization.locationDictionary) as Any? ?? NSNull(),
          "extras": geofence.extras ?? [:],
        ]
      )
    }
  }

  // MARK: - Effects

  private func apply(_ effects: [MotionStateMachine.Effect]) {
    for effect in effects {
      switch effect {
      case .startLocationUpdates(let distanceFilter):
        locationDriver.startUpdates(config: config, distanceFilter: distanceFilter)

      case .stopLocationUpdates:
        locationDriver.stopUpdates()

      case .setStationaryRegion(let latitude, let longitude, let radius):
        regionMonitor.setStationaryRegion(
          latitude: latitude, longitude: longitude, radius: radius
        )
        locationDriver.startSignificantChangeMonitoring()

      case .clearStationaryRegion:
        regionMonitor.clearStationaryRegion()

      case .emitMotionChange(let isMoving, let fix):
        var record = self.record(from: fix, isMoving: isMoving)
        record.event = "motionchange"
        // Persist the transition itself, not just emit it: the isMoving=true row
        // is the audit record of a wake, captured even with no JS listener.
        store.insert(record)
        store.prune(config: config)
        emit(
          "motionchange",
          ["isMoving": isMoving, "location": Serialization.locationDictionary(record)]
        )
        maybeSync()

      case .recordLocation(let fix, let isMoving):
        let record = self.record(from: fix, isMoving: isMoving)
        store.insert(record)
        store.prune(config: config)
        emit("location", Serialization.locationDictionary(record))
        maybeSync()

      case .log(let message):
        log(message)
      }
    }
    if !effects.isEmpty { persistState() }
  }

  private func persistState() {
    Config.motionState = machine.state.rawValue
    Config.odometer = machine.odometer
  }

  private func maybeSync() {
    guard config.url != nil, config.autoSync else { return }
    guard store.count() >= max(1, config.autoSyncThreshold) else { return }
    syncNow()
  }

  // MARK: - Ticker

  private func startTicker() {
    stopTicker()
    // Fires stop detection when CoreLocation goes quiet because the device has
    // genuinely stopped — the case where waiting for the next fix never resolves.
    ticker = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
      guard let self else { return }
      self.apply(self.machine.onTick())
    }
  }

  private func stopTicker() {
    ticker?.invalidate()
    ticker = nil
  }

  // MARK: - Helpers

  private func record(from fix: MotionStateMachine.Fix, isMoving: Bool) -> LocationRecord {
    LocationRecord(
      timestamp: fix.timestamp,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracy: fix.accuracy,
      altitude: fix.altitude,
      speed: fix.speed,
      heading: fix.heading,
      batteryIsCharging: UIDevice.current.batteryState == .charging
        || UIDevice.current.batteryState == .full,
      batteryLevel: Double(UIDevice.current.batteryLevel),
      odometer: machine.odometer,
      isMoving: isMoving
    )
  }

  func emit(_ event: String, _ payload: [String: Any]) {
    eventSink?(event, payload)
  }

  private func log(_ message: String) {
    if config.logLevel >= 3 { NSLog("[ExpoBgGeo] %@", message) }
  }
}
