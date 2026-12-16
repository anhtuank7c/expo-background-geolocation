import CoreMotion
import ExpoModulesCore
import Foundation

/**
 The Expo module: a declarative façade over `TrackingController`.

 As on Android, keep this file free of tracking logic. The module is created and
 destroyed with the React context; tracking is not.

 `TrackingController` is `@MainActor` (slice 3b). Expo's `ModuleDefinition` result
 builder cannot type-check `@MainActor` closures (it fails with "failed to produce
 diagnostic"), so instead each body hops to the main actor explicitly:
 - value-returning `AsyncFunction`s are `async` and wrap their work in
   `await MainActor.run { … }`;
 - `Promise`-style and `OnCreate`/`OnDestroy` bodies hop with `Task { @MainActor }`
   or `DispatchQueue.main.async` + `MainActor.assumeIsolated` (lifecycle hooks run
   on the JS thread, not main, so a plain `assumeIsolated` would trap).
 This is the façade half of formalising the "everything on main" invariant.
 */
public class BackgroundGeolocationModule: Module {

  public func definition() -> ModuleDefinition {
    Name("BackgroundGeolocation")

    Events(
      "location",
      "locationerror",
      "motionchange",
      "activitychange",
      "providerchange",
      "geofence",
      "geofenceschange",
      "http",
      "connectivitychange",
      "powersavechange",
      "enabledchange"
    )

    OnCreate {
      // Lifecycle hooks run on the JS thread; dispatch to main, where the
      // @MainActor controller lives, before touching it.
      DispatchQueue.main.async { [weak self] in
        MainActor.assumeIsolated {
          TrackingController.shared.initializeIfNeeded()
          TrackingController.shared.eventSink = { [weak self] event, payload in
            self?.sendEvent(event, payload)
          }
        }
      }
    }

    OnDestroy {
      DispatchQueue.main.async {
        MainActor.assumeIsolated { TrackingController.shared.eventSink = nil }
      }
    }

    // MARK: Lifecycle

    AsyncFunction("ready") { (config: [String: Any]) async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.initializeIfNeeded()
        TrackingController.shared.applyConfig(config)
        return TrackingController.shared.state()
      }
    }

    AsyncFunction("setConfig") { (config: [String: Any]) async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.applyConfig(config)
        return TrackingController.shared.state()
      }
    }

    AsyncFunction("reset") { (config: [String: Any]) async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.resetConfig(config)
        return TrackingController.shared.state()
      }
    }

    AsyncFunction("getState") { () async -> [String: Any] in
      await MainActor.run { TrackingController.shared.state() }
    }

    AsyncFunction("start") { () async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.start(trackingMode: 1)
        return TrackingController.shared.state()
      }
    }

    AsyncFunction("stop") { () async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.stop()
        return TrackingController.shared.state()
      }
    }

    AsyncFunction("startGeofences") { () async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.start(trackingMode: 0)
        return TrackingController.shared.state()
      }
    }

    // MARK: Motion

    AsyncFunction("changePace") { (isMoving: Bool) async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.changePace(isMoving)
        return TrackingController.shared.state()
      }
    }

    // MARK: Simulation (testing aid)

    AsyncFunction("startSimulation") { (params: [String: Any]) async -> [String: Any] in
      let routePoints = params["route"] as? [[String: Any]] ?? []
      let route = routePoints.map {
        SimulatedTrack.Point(
          latitude: $0["latitude"] as? Double ?? 0,
          longitude: $0["longitude"] as? Double ?? 0
        )
      }
      // Only honour recorded time when every point carries a timestamp.
      let times = routePoints.map { ($0["timestamp"] as? Double).map { Int64($0) } }
      let haveAllTimes = !times.isEmpty && times.allSatisfy { $0 != nil }
      let spec = SimulatedLocationDriver.Spec(
        points: route,
        speed: params["speed"] as? Double ?? 8,
        // The JS API passes the cadence in milliseconds; Timer wants seconds.
        interval: (params["interval"] as? Double ?? 1000) / 1000,
        loop: params["loop"] as? Bool ?? false,
        accuracy: params["accuracy"] as? Double ?? 5,
        times: haveAllTimes ? times.compactMap { $0 } : nil,
        useRecordedTime: params["useRecordedTime"] as? Bool ?? false,
        timeScale: params["timeScale"] as? Double ?? 1
      )
      return await MainActor.run {
        TrackingController.shared.startSimulation(spec)
        return TrackingController.shared.state()
      }
    }

    AsyncFunction("stopSimulation") { () async -> [String: Any] in
      await MainActor.run {
        TrackingController.shared.stopSimulation()
        return TrackingController.shared.state()
      }
    }

    // MARK: Geolocation

    AsyncFunction("getCurrentPosition") { (options: [String: Any], promise: Promise) in
      let timeout = (options["timeout"] as? Double).map { $0 / 1000 }
      let persist = options["persist"] as? Bool ?? true
      Task { @MainActor in
        TrackingController.shared.requestSingleFix(timeout: timeout, persist: persist) { record in
          guard let record else {
            return promise.reject("E_LOCATION_TIMEOUT", "Could not acquire a location fix")
          }
          promise.resolve(Serialization.locationDictionary(record))
        }
      }
    }

    AsyncFunction("watchPosition") { (_: [String: Any]) -> Int in
      // TODO(watchPosition): dedicated high-frequency request. See the Kotlin twin.
      0
    }

    AsyncFunction("stopWatchPosition") { (_: Int) -> Bool in true }

    // MARK: Odometer

    AsyncFunction("getOdometer") { () async -> Double in
      await MainActor.run { TrackingController.shared.odometer }
    }

    AsyncFunction("setOdometer") { (value: Double) async -> Double in
      await MainActor.run { TrackingController.shared.setOdometer(value) }
    }

    // MARK: Geofencing

    AsyncFunction("addGeofence") { (geofence: [String: Any]) async throws -> Bool in
      let record = try Self.geofenceRecord(from: geofence)
      await MainActor.run { TrackingController.shared.addGeofences([record]) }
      return true
    }

    AsyncFunction("addGeofences") { (geofences: [[String: Any]]) async throws -> Bool in
      let records = try geofences.map(Self.geofenceRecord(from:))
      await MainActor.run { TrackingController.shared.addGeofences(records) }
      return true
    }

    AsyncFunction("removeGeofence") { (identifier: String) async -> Bool in
      await MainActor.run { TrackingController.shared.removeGeofences(identifiers: [identifier]) }
      return true
    }

    AsyncFunction("removeGeofences") { (identifiers: [String]) async -> Bool in
      await MainActor.run { TrackingController.shared.removeGeofences(identifiers: identifiers) }
      return true
    }

    AsyncFunction("getGeofences") { () async -> [[String: Any]] in
      await MainActor.run {
        TrackingController.shared.locations.geofences().map(Serialization.geofenceDictionary)
      }
    }

    AsyncFunction("getGeofence") { (identifier: String) async -> [String: Any]? in
      await MainActor.run {
        TrackingController.shared.locations.geofence(identifier: identifier)
          .map(Serialization.geofenceDictionary)
      }
    }

    AsyncFunction("geofenceExists") { (identifier: String) async -> Bool in
      await MainActor.run {
        TrackingController.shared.locations.geofence(identifier: identifier) != nil
      }
    }

    // MARK: Persistence

    AsyncFunction("getLocations") { (query: [String: Any]) async -> [[String: Any]] in
      await MainActor.run {
        TrackingController.shared.locations.query(
          start: (query["start"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) },
          end: (query["end"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) },
          limit: query["limit"] as? Int,
          descending: (query["order"] as? String)?.uppercased() == "DESC"
        ).map(Serialization.locationDictionary)
      }
    }

    AsyncFunction("getCount") { () async -> Int in
      await MainActor.run { TrackingController.shared.locations.count() }
    }

    AsyncFunction("insertLocation") { (location: [String: Any]) async -> String in
      let coords = location["coords"] as? [String: Any] ?? [:]
      let record = LocationRecord(
        timestamp: Date(),
        latitude: coords["latitude"] as? Double ?? 0,
        longitude: coords["longitude"] as? Double ?? 0,
        accuracy: coords["accuracy"] as? Double ?? 0,
        extras: location["extras"] as? [String: Any]
      )
      return await MainActor.run { TrackingController.shared.locations.insert(record) }
    }

    AsyncFunction("destroyLocation") { (uuid: String) async -> Bool in
      await MainActor.run { TrackingController.shared.locations.delete(uuids: [uuid]) }
      return true
    }

    AsyncFunction("destroyLocations") { () async -> Bool in
      await MainActor.run { TrackingController.shared.locations.deleteAll() }
      return true
    }

    AsyncFunction("sync") { (promise: Promise) in
      Task { @MainActor in
        TrackingController.shared.syncNow { uploaded in
          promise.resolve(uploaded.map(Serialization.locationDictionary))
        }
      }
    }

    // MARK: Permissions & device

    AsyncFunction("requestPermission") { (permission: String?, promise: Promise) in
      if permission == "motion" {
        // CoreMotion prompts on first use; there is no explicit request API.
        return promise.resolve(3)
      }
      Task { @MainActor in
        let engine = TrackingController.shared.engine
        let wantsAlways =
          TrackingController.shared.config.locationAuthorizationRequest != "WhenInUse"
        engine.requestAuthorization(always: wantsAlways)
        // The delegate callback is what actually reports the outcome; resolve
        // with the current value and let JS subscribe to `providerchange` for
        // the transition. Resolving only on the callback deadlocks when the user
        // has already answered and iOS does not re-prompt.
        promise.resolve(TrackingController.shared.providerState()["status"] ?? 0)
      }
    }

    AsyncFunction("requestTemporaryFullAccuracy") { (purpose: String, promise: Promise) in
      Task { @MainActor in
        TrackingController.shared.engine.requestTemporaryFullAccuracy(purposeKey: purpose) {
          promise.resolve($0)
        }
      }
    }

    AsyncFunction("getProviderState") { () async -> [String: Any] in
      await MainActor.run { TrackingController.shared.providerState() }
    }

    AsyncFunction("getSensors") { () -> [String: Any] in
      [
        "platform": "ios",
        "accelerometer": CMMotionManager().isAccelerometerAvailable,
        "gyroscope": CMMotionManager().isGyroAvailable,
        "magnetometer": CMMotionManager().isMagnetometerAvailable,
        // The motion coprocessor that backs CMMotionActivityManager (step/activity).
        "motionHardware": CMMotionActivityManager.isActivityAvailable(),
      ]
    }

    AsyncFunction("isPowerSaveMode") { ProcessInfo.processInfo.isLowPowerModeEnabled }

    AsyncFunction("isIgnoringBatteryOptimizations") { true }  // Android-only concept

    // Android-only concept (OEM auto-start managers). iOS has no equivalent, so
    // the tri-state is always "unknown" here — never "enabled" — so cross-platform
    // onboarding can call it blindly without inferring a state iOS can't have.
    AsyncFunction("isAutoStartEnabled") { "unknown" }

    // Android-only concept; there is no Doze/battery-optimization exemption on
    // iOS. Resolve true so cross-platform onboarding code can call it blindly.
    AsyncFunction("requestIgnoreBatteryOptimizations") { true }

    // `target` is ignored: iOS exposes only a single app settings page (no
    // separate location / battery / auto-start screens to deep-link into).
    AsyncFunction("openSettings") { (_: String) -> Bool in
      guard let url = URL(string: UIApplication.openSettingsURLString) else { return false }
      DispatchQueue.main.async { UIApplication.shared.open(url) }
      return true
    }

    AsyncFunction("finishHeadlessTask") { (_: Int) -> Bool in
      true  // Android-only concept
    }
  }

  private static func geofenceRecord(from dict: [String: Any]) throws -> GeofenceRecord {
    guard let identifier = dict["identifier"] as? String,
          let latitude = dict["latitude"] as? Double,
          let longitude = dict["longitude"] as? Double,
          let radius = dict["radius"] as? Double
    else {
      throw Exception(
        name: "E_INVALID_GEOFENCE",
        description: "geofence requires identifier, latitude, longitude and radius"
      )
    }
    return GeofenceRecord(
      identifier: identifier,
      latitude: latitude,
      longitude: longitude,
      radius: radius,
      notifyOnEntry: dict["notifyOnEntry"] as? Bool ?? true,
      notifyOnExit: dict["notifyOnExit"] as? Bool ?? true,
      notifyOnDwell: dict["notifyOnDwell"] as? Bool ?? false,
      loiteringDelay: dict["loiteringDelay"] as? Int ?? 0,
      extras: dict["extras"] as? [String: Any]
    )
  }
}
