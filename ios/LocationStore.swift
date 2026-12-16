import Foundation
import SQLite3

struct LocationRecord {
  var uuid: String = UUID().uuidString
  var timestamp: Date
  var latitude: Double
  var longitude: Double
  var accuracy: Double
  var altitude: Double?
  var speed: Double?
  var heading: Double?
  var activityType: String = "unknown"
  var activityConfidence: Int = 0
  var batteryIsCharging: Bool = false
  var batteryLevel: Double = -1
  var odometer: Double = 0
  var isMoving: Bool = false
  var isSample: Bool = false
  var geofenceIdentifier: String?
  var geofenceAction: String?
  var extras: [String: Any]?
  /// What produced this row: "motionchange", "activitychange", "geofence", or
  /// nil for an ordinary tracked fix. Twin of LocationRecord.event on Android.
  var event: String?
  /// True when this row came from a route replay (startSimulation) rather than
  /// real hardware. Sent on HTTP sync so a server can tell simulated data apart.
  var mock: Bool = false
}

struct GeofenceRecord {
  var identifier: String
  var latitude: Double
  var longitude: Double
  var radius: Double
  var notifyOnEntry: Bool = true
  var notifyOnExit: Bool = true
  var notifyOnDwell: Bool = false
  var loiteringDelay: Int = 0
  var extras: [String: Any]?
}

/**
 Local persistence: the upload queue and the geofence registry.

 Raw sqlite3 rather than Core Data or a package, for the same reason as Android:
 this store is opened from a process that may have been launched directly into
 the background by CoreLocation, with no UI and no JS runtime. Zero dependencies
 keeps that path boring.

 All access is serialised onto one queue. sqlite3 is opened with
 `SQLITE_OPEN_FULLMUTEX` as a second belt, because region callbacks and the
 sync task genuinely do arrive concurrently.
 */
final class LocationStore {

  static let shared = LocationStore()

  private var db: OpaquePointer?
  private let queue = DispatchQueue(label: "expo.bggeo.store")

  private init() {
    open()
  }

  private var databaseURL: URL {
    let support = FileManager.default.urls(
      for: .applicationSupportDirectory, in: .userDomainMask
    )[0]
    try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
    return support.appendingPathComponent("expo_background_geolocation.sqlite")
  }

  private func open() {
    let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
    guard sqlite3_open_v2(databaseURL.path, &db, flags, nil) == SQLITE_OK else {
      NSLog("[ExpoBgGeo] failed to open database")
      return
    }
    exec("PRAGMA journal_mode=WAL;")
    exec(
      """
      CREATE TABLE IF NOT EXISTS locations (
        uuid TEXT PRIMARY KEY NOT NULL,
        timestamp REAL NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        accuracy REAL NOT NULL,
        altitude REAL, speed REAL, heading REAL,
        activity_type TEXT, activity_confidence INTEGER,
        battery_charging INTEGER, battery_level REAL,
        odometer REAL, is_moving INTEGER, is_sample INTEGER,
        geofence_identifier TEXT, geofence_action TEXT,
        extras TEXT,
        locked INTEGER NOT NULL DEFAULT 0,
        /* audit tag — motionchange / activitychange / geofence / null. Kept last
           (before mock) so column indexes match an ALTER-migrated DB (SELECT * is
           positional). */
        event TEXT,
        /* 1 = produced by a route replay (startSimulation). Appended after event
           for the same positional reason. */
        mock INTEGER NOT NULL DEFAULT 0
      );
      """
    )
    // Additive migrations for DBs created before these columns existed. There is
    // no version pragma here, so each ALTER is idempotent-by-ignored-error: on a
    // fresh DB the column already exists and sqlite3_exec's failure is discarded.
    exec("ALTER TABLE locations ADD COLUMN event TEXT;")
    exec("ALTER TABLE locations ADD COLUMN mock INTEGER NOT NULL DEFAULT 0;")
    exec("CREATE INDEX IF NOT EXISTS idx_locations_timestamp ON locations (timestamp);")
    exec(
      """
      CREATE TABLE IF NOT EXISTS geofences (
        identifier TEXT PRIMARY KEY NOT NULL,
        latitude REAL NOT NULL, longitude REAL NOT NULL, radius REAL NOT NULL,
        notify_on_entry INTEGER NOT NULL DEFAULT 1,
        notify_on_exit INTEGER NOT NULL DEFAULT 1,
        notify_on_dwell INTEGER NOT NULL DEFAULT 0,
        loitering_delay INTEGER NOT NULL DEFAULT 0,
        extras TEXT
      );
      """
    )
    // Recover anything a crash left claimed.
    exec("UPDATE locations SET locked = 0;")
  }

  // MARK: - Locations

  @discardableResult
  func insert(_ record: LocationRecord) -> String {
    queue.sync {
      let sql = """
        INSERT OR REPLACE INTO locations
        (uuid, timestamp, latitude, longitude, accuracy, altitude, speed, heading,
         activity_type, activity_confidence, battery_charging, battery_level,
         odometer, is_moving, is_sample, geofence_identifier, geofence_action, extras,
         event, mock, locked)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0);
        """
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return record.uuid }
      defer { sqlite3_finalize(stmt) }

      bindText(stmt, 1, record.uuid)
      sqlite3_bind_double(stmt, 2, record.timestamp.timeIntervalSince1970)
      sqlite3_bind_double(stmt, 3, record.latitude)
      sqlite3_bind_double(stmt, 4, record.longitude)
      sqlite3_bind_double(stmt, 5, record.accuracy)
      bindOptionalDouble(stmt, 6, record.altitude)
      bindOptionalDouble(stmt, 7, record.speed)
      bindOptionalDouble(stmt, 8, record.heading)
      bindText(stmt, 9, record.activityType)
      sqlite3_bind_int(stmt, 10, Int32(record.activityConfidence))
      sqlite3_bind_int(stmt, 11, record.batteryIsCharging ? 1 : 0)
      sqlite3_bind_double(stmt, 12, record.batteryLevel)
      sqlite3_bind_double(stmt, 13, record.odometer)
      sqlite3_bind_int(stmt, 14, record.isMoving ? 1 : 0)
      sqlite3_bind_int(stmt, 15, record.isSample ? 1 : 0)
      bindOptionalText(stmt, 16, record.geofenceIdentifier)
      bindOptionalText(stmt, 17, record.geofenceAction)
      bindOptionalText(stmt, 18, record.extras.flatMap(Serialization.jsonString))
      bindOptionalText(stmt, 19, record.event)
      sqlite3_bind_int(stmt, 20, record.mock ? 1 : 0)

      sqlite3_step(stmt)
      return record.uuid
    }
  }

  func count() -> Int {
    queue.sync {
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM locations;", -1, &stmt, nil) == SQLITE_OK
      else { return 0 }
      defer { sqlite3_finalize(stmt) }
      return sqlite3_step(stmt) == SQLITE_ROW ? Int(sqlite3_column_int(stmt, 0)) : 0
    }
  }

  func query(
    start: Date? = nil, end: Date? = nil, limit: Int? = nil, descending: Bool = false
  ) -> [LocationRecord] {
    queue.sync {
      var sql = "SELECT * FROM locations"
      var clauses: [String] = []
      if start != nil { clauses.append("timestamp >= ?") }
      if end != nil { clauses.append("timestamp <= ?") }
      if !clauses.isEmpty { sql += " WHERE " + clauses.joined(separator: " AND ") }
      sql += " ORDER BY timestamp \(descending ? "DESC" : "ASC")"
      if let limit { sql += " LIMIT \(limit)" }

      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return [] }
      defer { sqlite3_finalize(stmt) }
      var index: Int32 = 1
      if let start { sqlite3_bind_double(stmt, index, start.timeIntervalSince1970); index += 1 }
      if let end { sqlite3_bind_double(stmt, index, end.timeIntervalSince1970) }
      return readRecords(stmt)
    }
  }

  /// Claim pending records for upload; see the Kotlin twin for why.
  func claimBatch(limit: Int) -> [LocationRecord] {
    queue.sync {
      exec("BEGIN IMMEDIATE;")
      var stmt: OpaquePointer?
      let sql = "SELECT * FROM locations WHERE locked = 0 ORDER BY timestamp ASC LIMIT \(limit);"
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
        exec("ROLLBACK;")
        return []
      }
      let batch = readRecords(stmt)
      sqlite3_finalize(stmt)
      if !batch.isEmpty {
        let list = batch.map { "'\($0.uuid)'" }.joined(separator: ",")
        exec("UPDATE locations SET locked = 1 WHERE uuid IN (\(list));")
      }
      exec("COMMIT;")
      return batch
    }
  }

  func release(uuids: [String]) {
    guard !uuids.isEmpty else { return }
    queue.sync {
      let list = uuids.map { "'\($0)'" }.joined(separator: ",")
      exec("UPDATE locations SET locked = 0 WHERE uuid IN (\(list));")
    }
  }

  func delete(uuids: [String]) {
    guard !uuids.isEmpty else { return }
    queue.sync {
      let list = uuids.map { "'\($0)'" }.joined(separator: ",")
      exec("DELETE FROM locations WHERE uuid IN (\(list));")
    }
  }

  func deleteAll() {
    queue.sync { exec("DELETE FROM locations;") }
  }

  func prune(config: Config) {
    queue.sync {
      if config.maxDaysToPersist > 0 {
        let cutoff = Date().timeIntervalSince1970 - Double(config.maxDaysToPersist) * 86_400
        exec("DELETE FROM locations WHERE timestamp < \(cutoff);")
      }
      if config.maxRecordsToPersist > 0 {
        exec(
          """
          DELETE FROM locations WHERE uuid IN (
            SELECT uuid FROM locations ORDER BY timestamp DESC
            LIMIT -1 OFFSET \(config.maxRecordsToPersist)
          );
          """
        )
      }
    }
  }

  // MARK: - Geofences

  func upsert(geofences: [GeofenceRecord]) {
    queue.sync {
      for record in geofences {
        let sql = """
          INSERT OR REPLACE INTO geofences
          (identifier, latitude, longitude, radius, notify_on_entry, notify_on_exit,
           notify_on_dwell, loitering_delay, extras)
          VALUES (?,?,?,?,?,?,?,?,?);
          """
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { continue }
        bindText(stmt, 1, record.identifier)
        sqlite3_bind_double(stmt, 2, record.latitude)
        sqlite3_bind_double(stmt, 3, record.longitude)
        sqlite3_bind_double(stmt, 4, record.radius)
        sqlite3_bind_int(stmt, 5, record.notifyOnEntry ? 1 : 0)
        sqlite3_bind_int(stmt, 6, record.notifyOnExit ? 1 : 0)
        sqlite3_bind_int(stmt, 7, record.notifyOnDwell ? 1 : 0)
        sqlite3_bind_int(stmt, 8, Int32(record.loiteringDelay))
        bindOptionalText(stmt, 9, record.extras.flatMap(Serialization.jsonString))
        sqlite3_step(stmt)
        sqlite3_finalize(stmt)
      }
    }
  }

  func geofences() -> [GeofenceRecord] {
    queue.sync {
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, "SELECT * FROM geofences;", -1, &stmt, nil) == SQLITE_OK
      else { return [] }
      defer { sqlite3_finalize(stmt) }
      var out: [GeofenceRecord] = []
      while sqlite3_step(stmt) == SQLITE_ROW {
        out.append(
          GeofenceRecord(
            identifier: text(stmt, 0) ?? "",
            latitude: sqlite3_column_double(stmt, 1),
            longitude: sqlite3_column_double(stmt, 2),
            radius: sqlite3_column_double(stmt, 3),
            notifyOnEntry: sqlite3_column_int(stmt, 4) == 1,
            notifyOnExit: sqlite3_column_int(stmt, 5) == 1,
            notifyOnDwell: sqlite3_column_int(stmt, 6) == 1,
            loiteringDelay: Int(sqlite3_column_int(stmt, 7)),
            extras: text(stmt, 8).flatMap(Serialization.jsonObject)
          )
        )
      }
      return out
    }
  }

  func geofence(identifier: String) -> GeofenceRecord? {
    geofences().first { $0.identifier == identifier }
  }

  func removeGeofences(identifiers: [String]) {
    queue.sync {
      if identifiers.isEmpty {
        exec("DELETE FROM geofences;")
      } else {
        let list = identifiers.map { "'\($0)'" }.joined(separator: ",")
        exec("DELETE FROM geofences WHERE identifier IN (\(list));")
      }
    }
  }

  // MARK: - sqlite helpers

  private func exec(_ sql: String) {
    sqlite3_exec(db, sql, nil, nil, nil)
  }

  private func readRecords(_ stmt: OpaquePointer?) -> [LocationRecord] {
    var out: [LocationRecord] = []
    while sqlite3_step(stmt) == SQLITE_ROW {
      out.append(
        LocationRecord(
          uuid: text(stmt, 0) ?? UUID().uuidString,
          timestamp: Date(timeIntervalSince1970: sqlite3_column_double(stmt, 1)),
          latitude: sqlite3_column_double(stmt, 2),
          longitude: sqlite3_column_double(stmt, 3),
          accuracy: sqlite3_column_double(stmt, 4),
          altitude: optionalDouble(stmt, 5),
          speed: optionalDouble(stmt, 6),
          heading: optionalDouble(stmt, 7),
          activityType: text(stmt, 8) ?? "unknown",
          activityConfidence: Int(sqlite3_column_int(stmt, 9)),
          batteryIsCharging: sqlite3_column_int(stmt, 10) == 1,
          batteryLevel: sqlite3_column_double(stmt, 11),
          odometer: sqlite3_column_double(stmt, 12),
          isMoving: sqlite3_column_int(stmt, 13) == 1,
          isSample: sqlite3_column_int(stmt, 14) == 1,
          geofenceIdentifier: text(stmt, 15),
          geofenceAction: text(stmt, 16),
          extras: text(stmt, 17).flatMap(Serialization.jsonObject),
          // index 18 is `locked` (not read); 19 is the audit `event` tag; 20 is mock.
          event: text(stmt, 19),
          mock: sqlite3_column_int(stmt, 20) == 1
        )
      )
    }
    return out
  }

  private func text(_ stmt: OpaquePointer?, _ column: Int32) -> String? {
    guard sqlite3_column_type(stmt, column) != SQLITE_NULL,
          let cString = sqlite3_column_text(stmt, column)
    else { return nil }
    return String(cString: cString)
  }

  private func optionalDouble(_ stmt: OpaquePointer?, _ column: Int32) -> Double? {
    sqlite3_column_type(stmt, column) == SQLITE_NULL
      ? nil : sqlite3_column_double(stmt, column)
  }

  private func bindText(_ stmt: OpaquePointer?, _ index: Int32, _ value: String) {
    sqlite3_bind_text(stmt, index, (value as NSString).utf8String, -1, nil)
  }

  private func bindOptionalText(_ stmt: OpaquePointer?, _ index: Int32, _ value: String?) {
    if let value { bindText(stmt, index, value) } else { sqlite3_bind_null(stmt, index) }
  }

  private func bindOptionalDouble(_ stmt: OpaquePointer?, _ index: Int32, _ value: Double?) {
    if let value { sqlite3_bind_double(stmt, index, value) } else { sqlite3_bind_null(stmt, index) }
  }
}
