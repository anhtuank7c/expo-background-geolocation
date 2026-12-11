import Foundation

/**
 Tracking configuration.

 Persisted to UserDefaults as JSON. As on Android, the reason is process
 lifetime: iOS can relaunch the app directly into the background for a region
 event with no UI and no JS, and the tracking layer has to recover its settings
 without JavaScript's participation.
 */
/// JWT / Bearer authorization settings. All fields optional so a partial object
/// from JS decodes cleanly (synthesized Codable ignores absent optionals).
struct AuthorizationConfig: Codable {
  var strategy: String?
  var accessToken: String?
  var refreshToken: String?
  var refreshUrl: String?
  var refreshPayload: [String: AnyCodable]?
  var refreshHeaders: [String: String]?
  var expires: Double?
}

struct Config: Codable {
  // Geolocation
  var desiredAccuracy: Int = -1
  var distanceFilter: Double = 10
  var elasticityMultiplier: Double = 1
  var speedJumpFilter: Double = 300
  var desiredOdometerAccuracy: Double = 0
  var allowIdenticalLocations: Bool = false
  var enableTimestampMeta: Bool = false
  var locationAccuracyFilter: Double = 100
  /// Default timeout for getCurrentPosition when the call omits one, in ms.
  var locationTimeout: Double = 30000
  /// Explicit location-request interval in ms; 0 = derive from desiredAccuracy.
  var locationUpdateInterval: Int = 0
  var heartbeatInterval: Double = 0

  // Motion / stop detection
  /// Start directly in the moving state (true, default) vs. take a first fix and
  /// arm the stationary geofence immediately (false). Twin of the Kotlin field.
  var isMoving: Bool = true
  /// Debounce in ms before an automatic wake trigger engages moving; 0 disables.
  var motionTriggerDelay: Int = 0
  var stationaryRadius: Double = 150
  var stopTimeout: Double = 5
  var stopDetectionDelay: Double = 0
  var stopSpeedThreshold: Double = 0.8
  var stopOnStationary: Bool = false
  var stopAfterElapsedMinutes: Int = 0
  var disableStopDetection: Bool = false
  var disableMotionActivityUpdates: Bool = false
  var minimumActivityConfidence: Int = 50
  var triggerActivities: [String] = []

  // Persistence
  var maxDaysToPersist: Int = 3
  var maxRecordsToPersist: Int = -1

  // HTTP
  var url: String?
  var method: String = "POST"
  var headers: [String: String] = [:]
  var params: [String: AnyCodable] = [:]
  var extras: [String: AnyCodable] = [:]
  var autoSync: Bool = true
  var autoSyncThreshold: Int = 0
  var batchSync: Bool = false
  var maxBatchSize: Int = 100
  var httpRootProperty: String = "location"
  var httpDropStatuses: [Int] = [401, 403, 404, 410, 422]
  /// Per-request timeout in ms; 0 keeps the built-in default.
  var httpTimeout: Double = 0
  /// Only upload over WiFi / unmetered networks.
  var disableAutoSyncOnCellular: Bool = false
  /// persistMode: ALL(2), LOCATION(1), GEOFENCE(0), NONE(-1). Default ALL.
  var persistMode: Int = 2
  /// `{token}`-substitution template reshaping each location in the HTTP body
  /// (only — the persisted row and JS event stay canonical). Empty = off.
  var locationTemplate: String = ""
  /// As `locationTemplate`, but used for rows whose event is `geofence`.
  var geofenceTemplate: String = ""
  /// JWT / Bearer authorization and its auto-refresh settings. Fields are
  /// optional so a partial object from JS still decodes. See `Authorization`.
  var authorization: AuthorizationConfig?

  // Lifecycle
  var stopOnTerminate: Bool = true
  var startOnBoot: Bool = false
  var enableHeadless: Bool = false

  // iOS
  var activityType: String = "other"
  var pausesLocationUpdatesAutomatically: Bool = false
  var showsBackgroundLocationIndicator: Bool = false
  var locationAuthorizationRequest: String = "Always"

  // Debug
  var debug: Bool = false
  var logLevel: Int = 2

  /// Effective update interval hint. iOS has no interval knob on
  /// `startUpdatingLocation` — it is distance-driven — so this only feeds the
  /// state machine's tick.
  /// persistMode gate; twin of the Kotlin `shouldPersist`. Events still emit
  /// regardless — this only controls what is written to SQLite.
  /// The `Authorization` header value for HTTP uploads, or nil when no access
  /// token is configured.
  func authorizationHeader() -> String? {
    guard let token = authorization?.accessToken, !token.isEmpty else { return nil }
    return Authorization.headerValue(strategy: authorization?.strategy ?? "", accessToken: token)
  }

  func shouldPersist(_ event: String?) -> Bool {
    switch persistMode {
    case 2: return true
    case 1: return event != "geofence"
    case 0: return event == "geofence"
    default: return false
    }
  }

  var locationIntervalMs: Int {
    if locationUpdateInterval > 0 { return locationUpdateInterval }
    switch desiredAccuracy {
    case ..<(-1): return 1000
    case -1: return 5000
    case 0...10: return 10000
    case 11...100: return 30000
    default: return 60000
    }
  }
}

// MARK: - Persistence

extension Config {
  private static let configKey = "expo.backgroundgeolocation.config"
  private static let enabledKey = "expo.backgroundgeolocation.enabled"
  private static let trackingModeKey = "expo.backgroundgeolocation.trackingMode"
  private static let motionStateKey = "expo.backgroundgeolocation.motionState"
  private static let odometerKey = "expo.backgroundgeolocation.odometer"
  private static let monitoredGeofencesKey = "expo.backgroundgeolocation.monitoredGeofenceIds"

  static func load() -> Config {
    guard let data = UserDefaults.standard.data(forKey: configKey),
          let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return Config() }
    // Overlay the persisted keys onto a default Config rather than decoding
    // straight into Config.self. Swift's synthesized Decodable throws
    // `keyNotFound` for any missing non-optional key, so a config saved before a
    // field was added would fail to decode whole — and `try?` would silently
    // drop the user's entire saved configuration back to defaults on the first
    // launch after an app update. `merged(with:)` keeps the default for absent
    // keys (and ignores unknown ones), which is the forward/backward-compatible
    // behaviour this persisted-across-updates store needs. Twin of the Kotlin
    // `optString(..., default)` fromJson pattern.
    return Config().merged(with: dict)
  }

  func save() {
    guard let data = try? JSONEncoder().encode(self) else { return }
    UserDefaults.standard.set(data, forKey: Config.configKey)
  }

  static func clear() {
    UserDefaults.standard.removeObject(forKey: configKey)
  }

  static var isEnabled: Bool {
    get { UserDefaults.standard.bool(forKey: enabledKey) }
    set { UserDefaults.standard.set(newValue, forKey: enabledKey) }
  }

  static var trackingMode: Int {
    get { UserDefaults.standard.object(forKey: trackingModeKey) as? Int ?? 1 }
    set { UserDefaults.standard.set(newValue, forKey: trackingModeKey) }
  }

  static var motionState: String {
    get { UserDefaults.standard.string(forKey: motionStateKey) ?? "stopped" }
    set { UserDefaults.standard.set(newValue, forKey: motionStateKey) }
  }

  static var odometer: Double {
    get { UserDefaults.standard.double(forKey: odometerKey) }
    set { UserDefaults.standard.set(newValue, forKey: odometerKey) }
  }

  /// The user-geofence identifiers the OS is currently monitoring (the paged
  /// subset). Persisted so the relaunch/wake path can diff on/off without JS and
  /// a re-page survives process death. Twin of the Android accessor.
  static var monitoredGeofenceIds: [String] {
    get { UserDefaults.standard.stringArray(forKey: monitoredGeofencesKey) ?? [] }
    set { UserDefaults.standard.set(newValue, forKey: monitoredGeofencesKey) }
  }

  /// Shallow-merges a partial config from JS. Unknown keys are ignored rather
  /// than rejected, so a newer JS layer against an older native one degrades
  /// instead of throwing.
  func merged(with patch: [String: Any]) -> Config {
    guard var dict = dictionaryRepresentation else { return self }
    for (key, value) in patch {
      if key == "notification" { continue }  // Android-only
      dict[key] = value
    }
    guard let data = try? JSONSerialization.data(withJSONObject: dict),
          let merged = try? JSONDecoder().decode(Config.self, from: data)
    else { return self }
    return merged
  }

  var dictionaryRepresentation: [String: Any]? {
    guard let data = try? JSONEncoder().encode(self),
          let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return dict
  }
}

/// Minimal `Any` box so `params` can round-trip through Codable.
struct AnyCodable: Codable {
  let value: Any

  init(_ value: Any) { self.value = value }

  init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    if let v = try? container.decode(Bool.self) { value = v }
    else if let v = try? container.decode(Int.self) { value = v }
    else if let v = try? container.decode(Double.self) { value = v }
    else if let v = try? container.decode(String.self) { value = v }
    else if let v = try? container.decode([AnyCodable].self) { value = v.map(\.value) }
    else if let v = try? container.decode([String: AnyCodable].self) {
      value = v.mapValues(\.value)
    } else { value = NSNull() }
  }

  func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch value {
    case let v as Bool: try container.encode(v)
    case let v as Int: try container.encode(v)
    case let v as Double: try container.encode(v)
    case let v as String: try container.encode(v)
    case let v as [Any]: try container.encode(v.map(AnyCodable.init))
    case let v as [String: Any]: try container.encode(v.mapValues(AnyCodable.init))
    default: try container.encodeNil()
    }
  }
}
