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
    if let identifier = record.geofenceIdentifier {
      out["geofence"] = [
        "identifier": identifier,
        "action": record.geofenceAction ?? "UNKNOWN",
        "extras": record.extras ?? [:],
      ]
    }
    if let extras = record.extras { out["extras"] = extras }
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
