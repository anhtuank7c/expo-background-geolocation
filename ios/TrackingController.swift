import CoreLocation
import Foundation
import UIKit

/**
 Process-wide orchestrator. The iOS twin of `TrackingController.kt`.

 A singleton rather than state on the Expo module, because CoreLocation can
 relaunch the app straight into the background for a region event: the module
 may be constructed long after tracking has already resumed, or never.
 */
@MainActor
final class TrackingController: NSObject, LocationEngine.Listener, LocationDriverDelegate,
  RegionMonitorDelegate
{

  static let shared = TrackingController()

  /// Set while a React context exists. Nil in a background relaunch.
  var eventSink: ((String, [String: Any]) -> Void)?

  private(set) var config = Config.load()

  private let locationEngine = LocationEngine()
  private lazy var geofenceEngine = GeofenceEngine(manager: locationEngine.manager)

  // The tiering seam (roadmap M1). Effect application drives location and region
  // work through these protocols, never the concrete engines. On iOS 17+ the
  // location driver is the liveUpdates-backed one; on 16.4– it is the
  // CLLocationManager-backed LocationEngine. `locationEngine` / `geofenceEngine`
  // stay for the host concerns the protocols deliberately exclude: the shared
  // manager, authorization, activity updates and boundary-event delivery.
  private lazy var locationDriver: LocationDriver = makeLocationDriver()
  private lazy var regionMonitor: RegionMonitor = makeRegionMonitor()

  /// True on the platform-managed tier (iOS 17+): `liveUpdates` owns pause and
  /// resume, so the machine is policy-only and `apply(_:)` ignores its
  /// start/stop/stationary hardware effects.
  private var isPlatformManaged: Bool {
    if #available(iOS 17.0, *) { return true }
    return false
  }

  private func makeLocationDriver() -> LocationDriver {
    if #available(iOS 17.0, *) {
      let driver = LiveUpdatesDriver()
      driver.driverDelegate = self
      return driver
    }
    return locationEngine  // Legacy: delivers fixes through LocationEngine.Listener
  }

  private func makeRegionMonitor() -> RegionMonitor {
    if #available(iOS 17.0, *) {
      let monitor = CLMonitorRegionMonitor()
      monitor.delegate = self
      return monitor  // Modern: delivers boundaries through RegionMonitorDelegate
    }
    return geofenceEngine  // Legacy: boundaries arrive on LocationEngine.Listener
  }

  private lazy var machine = MotionStateMachine(config: config)
  private let store = LocationStore.shared

  private var ticker: Timer?
  private var initialized = false

  /// Last fix seen, so an activitychange audit row can be anchored while stationary.
  private var lastLocation: CLLocation?

  /// Last activity type surfaced to JS / the audit queue, for de-duplication.
  /// `CMMotionActivityManager` delivers an update every few seconds and flaps
  /// between `unknown` and `still`; without this, every delivery became an
  /// emitted event and a SQLite row (a single 8.5 h device session produced
  /// ~6700 activitychange rows against ~770 real fixes). Transient on purpose:
  /// a fresh process re-records the first observed activity.
  private var lastEmittedActivity = "unknown"

  /// A paging round ran before any fix was available; re-page on the next one.
  private var pendingGeofenceRepage = false

  // nonisolated so the `shared` singleton can be constructed from the static
  // initializer without a main-actor hop; the stored-property defaults it runs
  // (Config.load(), LocationStore.shared, nils) are all nonisolated-safe.
  private nonisolated override init() {
    super.init()
  }

  // MARK: - Setup

  func initializeIfNeeded(relaunchedForLocation: Bool = false) {
    guard !initialized else { return }
    initialized = true
    locationEngine.listener = self
    machine.restore(
      state: MotionStateMachine.State(rawValue: Config.motionState) ?? .stopped,
      odometer: Config.odometer
    )
    // On iOS 17+ the platform owns pause/resume; demote the machine to policy so
    // it does not run the software stop-timer against liveUpdates (see
    // LiveUpdatesDriver). No-op (false) on Legacy.
    machine.setPlatformManagesMotion(isPlatformManaged)
    UIDevice.current.isBatteryMonitoringEnabled = true
    log("initialized; restored state=\(machine.state.rawValue) odometer=\(machine.odometer)")

    // If a previous session was tracking and iOS relaunched us, resume without
    // waiting for JS to call start().
    if Config.isEnabled, machine.state != .stopped {
      resumeAfterRelaunch()
    } else if relaunchedForLocation {
      // iOS relaunched us for a location event but tracking is OFF. This is the
      // force-quit-after-stop case: a durable location-client registration (a
      // leftover CLMonitor, or a session that outlived the killed process) made
      // iOS wake us and keeps the indicator lit. Proactively release every
      // location client so iOS de-registers us and stops relaunching.
      locationDriver.stopUpdates()
      regionMonitor.teardown()
    }
  }

  private func resumeAfterRelaunch() {
    log("resuming after relaunch in state \(machine.state.rawValue)")
    if isPlatformManaged {
      // Slice 3 (roadmap M1): on iOS 17+ rebuild the liveUpdates loop, its
      // CLBackgroundActivitySession and (iOS 18+) its CLServiceSession(.always)
      // right here — reached from the AppDelegate's didFinishLaunching, which
      // Apple requires to happen early, before the JS bundle loads. One
      // startUpdates covers both MOVING and STATIONARY because liveUpdates
      // self-manages pause/resume; the region monitor is rebuilt by
      // repageGeofences() below. ⚠️ device-UNVERIFIED — see TODO(live-verify).
      locationDriver.startUpdates(
        config: config, distanceFilter: machine.effectiveDistanceFilter(speed: nil)
      )
    } else {
      switch machine.state {
      case .moving:
        // resume(), not start(): the machine was just restored to .moving, and
        // start() is a no-op unless .stopped, so it would never re-arm the
        // location client. The anchor is unused in the moving branch. Twin of
        // the Android TrackingService/BootReceiver resume() path.
        apply(machine.resume())
      case .stationary:
        // The region survives relaunch in CoreLocation's own store, but
        // re-registering is cheap and guards against it having been evicted.
        locationDriver.startSignificantChangeMonitoring()
      case .stopped:
        break
      }
    }
    locationEngine.startActivityUpdates(config: config)
    repageGeofences()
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
    repageGeofences()
    emit("enabledchange", ["enabled": true])
  }

  func stop() {
    Config.isEnabled = false
    apply(machine.stop())
    locationEngine.stopActivityUpdates()
    locationDriver.stopSignificantChangeMonitoring()
    // Explicit, because apply(machine.stop())'s stopLocationUpdates is skipped on
    // the managed tier; idempotent on Legacy (already stopped by that effect).
    locationDriver.stopUpdates()
    // Geofencing follows the session: fully release OS monitoring so the location
    // indicator goes dark and a force-quit app is not relaunched. teardown() (not
    // removeAll()) drops the CLMonitor instance and its events subscription, which
    // removeAll() left alive as a durable background-location registration. The
    // SQLite registry survives; start() re-pages it.
    regionMonitor.teardown()
    Config.monitoredGeofenceIds = []
    stopTicker()
    persistState()
    emit("enabledchange", ["enabled": false])
  }

  func changePace(_ isMoving: Bool) {
    apply(machine.changePace(isMoving: isMoving))
  }

  // MARK: - Simulation (testing aid)

  /// True while a route replay is standing in for the real location driver.
  private var isSimulating: Bool { locationDriver is SimulatedLocationDriver }

  /// Replay `spec` as synthetic fixes through the normal pipeline. Swaps the
  /// simulated driver in for the real one, starts the session and forces MOVING
  /// so fixes are recorded. Needs location authorization, like real tracking.
  /// See `SimulatedLocationDriver`.
  func startSimulation(_ spec: SimulatedLocationDriver.Spec) {
    if !isSimulating {
      // Swap the simulated driver in for the real one (stopped first) so the
      // machine's start/stop effects drive the replay, not the hardware.
      locationDriver.stopUpdates()
      let sim = SimulatedLocationDriver(spec: spec)
      sim.driverDelegate = self
      locationDriver = sim
    }
    if machine.state == .stopped {
      start(trackingMode: 1)
    } else {
      changePace(true)
    }
    // Guarantee the replay is running even when the machine was already MOVING
    // (changePace is then a no-op and emits no startLocationUpdates). Idempotent.
    locationDriver.startUpdates(config: config, distanceFilter: 0)
  }

  /// Stop a running route replay, restore the real driver and end the session.
  func stopSimulation() {
    if isSimulating {
      locationDriver.stopUpdates()
      locationDriver = makeLocationDriver()
    }
    stop()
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
  var engine: LocationEngine { locationEngine }

  // Geofence mutation lives here, not in the module façade (invariant #1), so it
  // always goes through the tiered `regionMonitor` — CLMonitor on iOS 17+,
  // CLCircularRegion on Legacy — never the concrete engine. Persist first, then
  // monitor (invariant #5-adjacent: the registry survives even if monitoring is
  // reset on relaunch).
  func addGeofences(_ records: [GeofenceRecord]) {
    store.upsert(geofences: records)
    repageGeofences()
  }

  /// Remove the named geofences, or every geofence when `identifiers` is empty.
  func removeGeofences(identifiers: [String]) {
    let targets = identifiers.isEmpty ? store.geofences().map(\.identifier) : identifiers
    store.removeGeofences(identifiers: targets)
    repageGeofences()
  }

  /// Re-run the pager and reconcile what the OS monitors ("infinite geofencing").
  /// Safe to call with no JS (invariant #4). Unlike Android, both iOS region
  /// monitors reconcile against the full list and re-adding a monitored region
  /// does not re-fire — so the whole desired set is passed to `sync`.
  ///
  /// TODO(paging-verify): the decision layer (GeofencePager) is unit-tested and
  /// this wiring compiles, but the end-to-end re-page/wake has NOT been run on a
  /// device — load ~500 fences, walk out of the proximity fence, confirm
  /// geofenceschange + ENTER/EXIT on the new set. Region events lag 3–5 min.
  func repageGeofences() {
    // Geofence monitoring follows the tracking session: while stopped, monitor
    // nothing. Otherwise a background relaunch, a config change or an
    // addGeofence while stopped would re-arm CLMonitor and keep the iOS
    // location indicator (and battery drain) alive after stop(). The persisted
    // registry is untouched; start() re-pages from it. Resetting the monitored
    // set here also guarantees start()'s pager sees an empty prior set and
    // actually re-adds every fence.
    guard Config.isEnabled else {
      if !Config.monitoredGeofenceIds.isEmpty { regionMonitor.removeAll() }
      Config.monitoredGeofenceIds = []
      pendingGeofenceRepage = false
      return
    }
    let all = store.geofences()
    let prev = Set(Config.monitoredGeofenceIds)
    let cap = GeofenceEngine.maxMonitoredRegions - 2  // reserve stationary + proximity

    let plan: GeofencePager.Plan
    if let loc = lastLocation {
      pendingGeofenceRepage = false
      plan = GeofencePager.plan(
        all: all,
        currentLatitude: loc.coordinate.latitude,
        currentLongitude: loc.coordinate.longitude,
        capacity: cap,
        previouslyMonitored: prev
      )
    } else {
      pendingGeofenceRepage = all.count > cap + 1
      plan = GeofencePager.planWithoutLocation(
        all: all, capacity: cap, previouslyMonitored: prev
      )
    }

    var monitorList = plan.monitored
    if let proximity = plan.proximity { monitorList.append(proximityRecord(proximity)) }
    regionMonitor.sync(monitorList)

    Config.monitoredGeofenceIds = plan.monitored.map(\.identifier)
    if !plan.turnedOn.isEmpty || !plan.turnedOff.isEmpty {
      emitGeofencesChange(on: plan.turnedOn, off: plan.turnedOff)
    }
  }

  private func proximityRecord(_ p: GeofencePager.Proximity) -> GeofenceRecord {
    GeofenceRecord(
      identifier: GeofenceEngine.proximityIdentifier,
      latitude: p.latitude,
      longitude: p.longitude,
      radius: p.radius,
      notifyOnEntry: false,
      notifyOnExit: true
    )
  }

  private func emitGeofencesChange(on: [GeofenceRecord], off: [String]) {
    emit(
      "geofenceschange",
      ["on": on.map(Serialization.geofenceDictionary), "off": off]
    )
  }

  func requestSingleFix(
    timeout: TimeInterval?, persist: Bool, completion: @escaping (LocationRecord?) -> Void
  ) {
    // Default the timeout from config.locationTimeout (ms) when the call omits
    // one, so the fallback lives here rather than in the façade (invariant #1).
    let effective = timeout ?? config.locationTimeout / 1000
    // One-shot fixes always go through the shared CLLocationManager (a host
    // concern on every tier), never the continuous driver — see LocationDriver.
    locationEngine.requestSingleFix(timeout: effective) { [weak self] location in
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
        // SyncService delivers this on a URLSession background queue; hop to the
        // main actor before touching the controller and emitting to JS.
        Task { @MainActor in
          self?.emit("http", ["success": success, "status": status, "responseText": text])
        }
      },
      completion: { completion?(queued) }
    )
  }

  // MARK: - LocationEngine.Listener

  func onLocation(_ location: CLLocation) {
    ingest(location: location)
  }

  /// Shared location sink for both delivery paths: the Legacy
  /// `CLLocationManagerDelegate` (`onLocation`) and the modern
  /// `LocationDriverDelegate` (`locationDriver(_:didUpdate:)`).
  private func ingest(location: CLLocation) {
    // lastLocation is kept so an activitychange arriving while stationary (no
    // fresh fix) can be persisted as an audit row anchored to the last position.
    lastLocation = location
    var fix = MotionStateMachine.Fix(from: location)
    // Tag fixes from a route replay so persisted rows and JS events are
    // distinguishable from real GPS.
    fix.mock = isSimulating
    apply(machine.onLocation(fix))
    // A paging round that ran before the first fix re-pages now we have a position.
    if pendingGeofenceRepage { repageGeofences() }
  }

  func onLocationError(code: Int, message: String) {
    emit("locationerror", ["code": code, "message": message])
  }

  func onActivity(type: String, confidence: Int) {
    // Emit + persist only on a genuine transition. `unknown` is CoreMotion
    // declining to classify, never a real activity, so it is dropped outright;
    // repeats of the same type are collapsed. This de-dup is the sole guard
    // against CoreMotion's every-few-seconds unknown<->still flapping flooding
    // the JS listener and the SQLite audit queue. The wake decision below still
    // sees every delivery, so detection latency is unchanged.
    if type != "unknown", type != lastEmittedActivity {
      lastEmittedActivity = type
      emit("activitychange", ["type": type, "confidence": confidence])
      // Persist an audit row so the activity timeline survives without JS — an
      // activity-triggered wake leaves a trace a geofence-triggered one does not.
      // Anchored to the last known fix; skipped if we have never had one.
      if Config.isEnabled, let loc = lastLocation {
        var rec = record(from: MotionStateMachine.Fix(from: loc), isMoving: machine.state == .moving)
        rec.event = "activitychange"
        rec.activityType = type
        rec.activityConfidence = confidence
        persist(rec)
        maybeSync()
      }
    }
    apply(machine.onActivityChange(type: type, confidence: confidence))
  }

  func onRegionExit(identifier: String) {
    if identifier == GeofenceEngine.stationaryIdentifier {
      apply(machine.onStationaryExit(fix: nil))
    } else if identifier == GeofenceEngine.proximityIdentifier {
      // The internal paging fence: leaving it re-pages to the new nearest set.
      // Runs with no JS (invariant #4). A single fix refreshes the ranking centre
      // (single fixes bypass `ingest`, so update lastLocation explicitly here).
      requestSingleFix(timeout: 10, persist: false) { [weak self] record in
        guard let self else { return }
        if let record {
          self.lastLocation = CLLocation(latitude: record.latitude, longitude: record.longitude)
        }
        self.repageGeofences()
      }
    } else {
      handleUserGeofence(identifier: identifier, action: "EXIT")
    }
  }

  func onRegionEnter(identifier: String) {
    guard identifier != GeofenceEngine.stationaryIdentifier,
          identifier != GeofenceEngine.proximityIdentifier
    else { return }
    handleUserGeofence(identifier: identifier, action: "ENTER")
  }

  func onAuthorizationChange() {
    emit("providerchange", providerState())
  }

  // MARK: - LocationDriverDelegate (modern / platform-managed tier)

  func locationDriver(_ driver: LocationDriver, didUpdate location: CLLocation) {
    ingest(location: location)
  }

  func locationDriver(_ driver: LocationDriver, didFailWithCode code: Int, message: String) {
    onLocationError(code: code, message: message)
  }

  func locationDriver(_ driver: LocationDriver, didObservePlatformStationary isStationary: Bool) {
    // liveUpdates paused (stationary) or resumed (moving) itself: this is the
    // sole stop/resume trigger on this tier, in place of the software stop-timer.
    apply(machine.onPlatformStationary(isStationary: isStationary))
  }

  // MARK: - RegionMonitorDelegate (modern / CLMonitor tier)

  // CLMonitor boundaries route to the same handlers as the Legacy
  // CLLocationManagerDelegate path, so stationary-vs-user routing lives in one place.
  func regionMonitor(_ monitor: RegionMonitor, didEnter identifier: String) {
    onRegionEnter(identifier: identifier)
  }

  func regionMonitor(_ monitor: RegionMonitor, didExit identifier: String) {
    onRegionExit(identifier: identifier)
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
        self.persist(record)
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
        // Idempotent on the managed tier: starts the liveUpdates session once,
        // then only updates the software filter.
        locationDriver.startUpdates(config: config, distanceFilter: distanceFilter)

      case .stopLocationUpdates:
        // On the managed tier liveUpdates pauses itself while stationary, so a
        // motion-transition stop must not tear the session down — only stop()
        // does. On Legacy this is the real hardware off-switch.
        if !isPlatformManaged { locationDriver.stopUpdates() }

      case .setStationaryRegion(let latitude, let longitude, let radius):
        // The managed tier self-pauses, so the stationary CLCircularRegion and
        // its significant-change backstop are redundant there; skip them.
        if !isPlatformManaged {
          regionMonitor.setStationaryRegion(
            latitude: latitude, longitude: longitude, radius: radius
          )
          locationDriver.startSignificantChangeMonitoring()
        }

      case .clearStationaryRegion:
        if !isPlatformManaged { regionMonitor.clearStationaryRegion() }

      case .emitMotionChange(let isMoving, let fix):
        var record = self.record(from: fix, isMoving: isMoving)
        record.event = "motionchange"
        // Persist the transition itself, not just emit it: the isMoving=true row
        // is the audit record of a wake, captured even with no JS listener.
        persist(record)
        emit(
          "motionchange",
          ["isMoving": isMoving, "location": Serialization.locationDictionary(record)]
        )
        maybeSync()

      case .recordLocation(let fix, let isMoving):
        let record = self.record(from: fix, isMoving: isMoving)
        persist(record)
        emit("location", Serialization.locationDictionary(record))
        maybeSync()

      case .log(let message):
        log(message)

      case .requestStop:
        // The machine ended its own session (stopOnStationary /
        // stopAfterElapsedMinutes). Tear down via the host stop() path; it is
        // re-entrant-safe because the machine is already .stopped, so the
        // stop() → apply(machine.stop()) inside does nothing.
        stop()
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
    // The Timer is scheduled on (and fires on) the main run loop, so reaching the
    // main-actor controller through `assumeIsolated` is valid.
    ticker = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self else { return }
        self.apply(self.machine.onTick())
      }
    }
  }

  private func stopTicker() {
    ticker?.invalidate()
    ticker = nil
  }

  // MARK: - Helpers

  /// Persist an auto-recorded row subject to persistMode, then prune. Returns
  /// whether it was stored. Emission is unconditional at the call sites, so a
  /// persistMode that drops a row still fires its JS event. Explicit API inserts
  /// (getCurrentPosition, insertLocation) bypass this and always store.
  @discardableResult
  private func persist(_ record: LocationRecord) -> Bool {
    guard config.shouldPersist(record.event) else { return false }
    store.insert(record)
    store.prune(config: config)
    return true
  }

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
      isMoving: isMoving,
      mock: fix.mock
    )
  }

  func emit(_ event: String, _ payload: [String: Any]) {
    eventSink?(event, payload)
  }

  private func log(_ message: String) {
    if config.logLevel >= 3 { NSLog("[ExpoBgGeo] %@", message) }
  }
}
