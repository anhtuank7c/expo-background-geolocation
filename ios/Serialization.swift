import Foundation

/// Conversions between our records, JSON (persistence + HTTP) and the plain
/// dictionaries that Expo Modules marshals to JS.
enum Serialization {

  private static let iso8601: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    formatter.timeZone = TimeZone(identifier: "UTC")
    return formatter
  }()

  static func isoTimestamp(_ date: Date) -> String {
    iso8601.string(from: date)
  }

  static func locationDictionary(_ record: LocationRecord) -> [String: Any] {
    var out: [String: Any] = [
      "uuid": record.uuid,
      "timestamp": isoTimestamp(record.timestamp),
      "age": Int(Date().timeIntervalSince(record.timestamp) * 1000),
      "coords": [
        "latitude": record.latitude,
        "longitude": record.longitude,
        "accuracy": record.accuracy,
        "altitude": record.altitude as Any?,
        "speed": record.speed as Any?,
        "heading": record.heading as Any?,
      ].compactMapValues { $0 },
      "activity": [
        "type": record.activityType,
        "confidence": record.activityConfidence,
      ],
      "battery": [
        "isCharging": record.batteryIsCharging,
        "level": record.batteryLevel,
      ],
      "odometer": record.odometer,
      "isMoving": record.isMoving,
      "sample": record.isSample,
    ]
    if let event = record.event { out["event"] = event }
    if record.mock { out["mock"] = true }
    if let identifier = record.geofenceIdentifier {
      out["geofence"] = [
        "identifier": identifier,
        "action": record.geofenceAction ?? "UNKNOWN",
        "extras": record.extras ?? [:],
      ]
    }
    // Config-level extras (constant metadata on every location) are the base;
    // per-record extras win on key conflicts. Read the persisted config (not the
    // @MainActor controller's in-memory copy) so this stays callable off the main
    // actor — e.g. from SyncService's background upload — without an isolation
    // hop; every config mutation saves, so the two are equal. enableTimestampMeta
    // adds raw clocks.
    let config = Config.load()
    let merged = config.extras.mapValues(\.value)
      .merging(record.extras ?? [:]) { _, record in record }
    if !merged.isEmpty { out["extras"] = merged }
    if config.enableTimestampMeta {
      out["timestampMeta"] = [
        "time": Int(record.timestamp.timeIntervalSince1970 * 1000),
        "systemTime": Int(Date().timeIntervalSince1970 * 1000),
      ]
    }
    return out
  }

  static func geofenceDictionary(_ record: GeofenceRecord) -> [String: Any] {
    [
      "identifier": record.identifier,
      "latitude": record.latitude,
      "longitude": record.longitude,
      "radius": record.radius,
      "notifyOnEntry": record.notifyOnEntry,
      "notifyOnExit": record.notifyOnExit,
      "notifyOnDwell": record.notifyOnDwell,
      "loiteringDelay": record.loiteringDelay,
      "extras": record.extras ?? [:],
    ]
  }

  static func jsonString(_ object: [String: Any]) -> String? {
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object)
    else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func jsonObject(_ string: String) -> [String: Any]? {
    guard let data = string.data(using: .utf8) else { return nil }
    return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
  }
}
