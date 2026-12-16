package expo.modules.backgroundgeolocation

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID

data class LocationRecord(
    val uuid: String = UUID.randomUUID().toString(),
    val timestamp: Long,
    val latitude: Double,
    val longitude: Double,
    val accuracy: Float,
    val altitude: Double? = null,
    val altitudeAccuracy: Float? = null,
    val speed: Float? = null,
    val speedAccuracy: Float? = null,
    val heading: Float? = null,
    val headingAccuracy: Float? = null,
    val activityType: String = "unknown",
    val activityConfidence: Int = 0,
    val batteryIsCharging: Boolean = false,
    val batteryLevel: Float = -1f,
    val odometer: Float = 0f,
    val isMoving: Boolean = false,
    val isSample: Boolean = false,
    val geofenceIdentifier: String? = null,
    val geofenceAction: String? = null,
    val extras: String? = null,
    /**
     * What produced this row: "motionchange", "activitychange", "geofence", or
     * null for an ordinary tracked fix. Lets a trace be audited after the fact —
     * e.g. to tell a geofence-triggered wake from an activity-triggered one —
     * without a live JS listener having been attached. See TrackingController.
     */
    val event: String? = null,
    /**
     * True when this row came from a route replay (startSimulation) rather than
     * real location hardware. Sent on HTTP sync so a server can tell simulated
     * data apart. See RouteSimulator.
     */
    val mock: Boolean = false,
)

data class GeofenceRecord(
    val identifier: String,
    val latitude: Double,
    val longitude: Double,
    val radius: Float,
    val notifyOnEntry: Boolean = true,
    val notifyOnExit: Boolean = true,
    val notifyOnDwell: Boolean = false,
    val loiteringDelay: Int = 0,
    val extras: String? = null,
)

/**
 * Local persistence: the location upload queue and the geofence registry.
 *
 * Why raw SQLite rather than Room: this store is opened from the foreground
 * service, from broadcast receivers and from a WorkManager worker, in processes
 * that may have no React context. Keeping the dependency surface at zero makes
 * that boring. It also keeps the library installable without KSP.
 *
 * Why not expo-sqlite: the same reason — that module needs a live JS runtime.
 */
class LocationStore private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE $TABLE_LOCATIONS (
              uuid TEXT PRIMARY KEY NOT NULL,
              timestamp INTEGER NOT NULL,
              latitude REAL NOT NULL,
              longitude REAL NOT NULL,
              accuracy REAL NOT NULL,
              altitude REAL,
              altitude_accuracy REAL,
              speed REAL,
              speed_accuracy REAL,
              heading REAL,
              heading_accuracy REAL,
              activity_type TEXT,
              activity_confidence INTEGER,
              battery_charging INTEGER,
              battery_level REAL,
              odometer REAL,
              is_moving INTEGER,
              is_sample INTEGER,
              geofence_identifier TEXT,
              geofence_action TEXT,
              extras TEXT,
              /* motionchange / activitychange / geofence / null. See LocationRecord.event. */
              event TEXT,
              /* 1 = produced by a route replay (startSimulation). See LocationRecord.mock. */
              mock INTEGER NOT NULL DEFAULT 0,
              /* 0 = pending, 1 = in-flight. Lets a crashed upload recover. */
              locked INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_locations_timestamp ON $TABLE_LOCATIONS (timestamp)")
        db.execSQL(
            """
            CREATE TABLE $TABLE_GEOFENCES (
              identifier TEXT PRIMARY KEY NOT NULL,
              latitude REAL NOT NULL,
              longitude REAL NOT NULL,
              radius REAL NOT NULL,
              notify_on_entry INTEGER NOT NULL DEFAULT 1,
              notify_on_exit INTEGER NOT NULL DEFAULT 1,
              notify_on_dwell INTEGER NOT NULL DEFAULT 0,
              loitering_delay INTEGER NOT NULL DEFAULT 0,
              extras TEXT
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Additive migrations only: users' unsynced locations live in here, so
        // prefer ALTER TABLE ADD COLUMN over a destructive recreate.
        if (oldVersion < 1) onCreate(db)
        // v2: audit `event` column (motionchange/activitychange/geofence).
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE $TABLE_LOCATIONS ADD COLUMN event TEXT")
        }
        // v3: `mock` flag for route-replay (startSimulation) rows.
        if (oldVersion < 3) {
            db.execSQL("ALTER TABLE $TABLE_LOCATIONS ADD COLUMN mock INTEGER NOT NULL DEFAULT 0")
        }
    }

    // -- Locations -----------------------------------------------------------

    fun insert(record: LocationRecord): String {
        writableDatabase.insertWithOnConflict(
            TABLE_LOCATIONS, null, record.toValues(), SQLiteDatabase.CONFLICT_REPLACE
        )
        return record.uuid
    }

    fun count(): Int =
        readableDatabase.rawQuery("SELECT COUNT(*) FROM $TABLE_LOCATIONS", null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else 0
        }

    fun query(
        start: Long? = null,
        end: Long? = null,
        limit: Int? = null,
        descending: Boolean = false,
    ): List<LocationRecord> {
        val where = mutableListOf<String>()
        val args = mutableListOf<String>()
        start?.let { where += "timestamp >= ?"; args += it.toString() }
        end?.let { where += "timestamp <= ?"; args += it.toString() }
        return readableDatabase.query(
            TABLE_LOCATIONS,
            null,
            where.takeIf { it.isNotEmpty() }?.joinToString(" AND "),
            args.takeIf { it.isNotEmpty() }?.toTypedArray(),
            null, null,
            "timestamp ${if (descending) "DESC" else "ASC"}",
            limit?.toString(),
        ).use { it.toRecords() }
    }

    /**
     * Claim up to [limit] pending records for upload, marking them in-flight so
     * a concurrent sync does not send them twice. Call [release] or [delete]
     * afterwards — a crash between the two leaves them locked, which
     * [releaseAll] clears on next start.
     */
    fun claimBatch(limit: Int): List<LocationRecord> {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val batch = db.query(
                TABLE_LOCATIONS, null, "locked = 0", null, null, null, "timestamp ASC",
                limit.toString()
            ).use { it.toRecords() }
            if (batch.isNotEmpty()) {
                val placeholders = batch.joinToString(",") { "?" }
                db.execSQL(
                    "UPDATE $TABLE_LOCATIONS SET locked = 1 WHERE uuid IN ($placeholders)",
                    batch.map { it.uuid }.toTypedArray()
                )
            }
            db.setTransactionSuccessful()
            return batch
        } finally {
            db.endTransaction()
        }
    }

    fun release(uuids: List<String>) {
        if (uuids.isEmpty()) return
        val placeholders = uuids.joinToString(",") { "?" }
        writableDatabase.execSQL(
            "UPDATE $TABLE_LOCATIONS SET locked = 0 WHERE uuid IN ($placeholders)",
            uuids.toTypedArray()
        )
    }

    fun releaseAll() {
        writableDatabase.execSQL("UPDATE $TABLE_LOCATIONS SET locked = 0")
    }

    fun delete(uuids: List<String>): Int {
        if (uuids.isEmpty()) return 0
        val placeholders = uuids.joinToString(",") { "?" }
        return writableDatabase.delete(
            TABLE_LOCATIONS, "uuid IN ($placeholders)", uuids.toTypedArray()
        )
    }

    fun deleteAll(): Int = writableDatabase.delete(TABLE_LOCATIONS, null, null)

    /** Enforce maxDaysToPersist / maxRecordsToPersist. Call after each insert. */
    fun prune(config: Config) {
        val db = writableDatabase
        if (config.maxDaysToPersist > 0) {
            val cutoff = System.currentTimeMillis() - config.maxDaysToPersist * 86_400_000L
            db.delete(TABLE_LOCATIONS, "timestamp < ?", arrayOf(cutoff.toString()))
        }
        if (config.maxRecordsToPersist > 0) {
            db.execSQL(
                """
                DELETE FROM $TABLE_LOCATIONS WHERE uuid IN (
                  SELECT uuid FROM $TABLE_LOCATIONS
                  ORDER BY timestamp DESC LIMIT -1 OFFSET ?
                )
                """.trimIndent(),
                arrayOf(config.maxRecordsToPersist.toString())
            )
        }
    }

    // -- Geofences -----------------------------------------------------------

    fun upsertGeofences(geofences: List<GeofenceRecord>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            geofences.forEach {
                db.insertWithOnConflict(
                    TABLE_GEOFENCES, null, it.toValues(), SQLiteDatabase.CONFLICT_REPLACE
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun geofences(): List<GeofenceRecord> =
        readableDatabase.query(TABLE_GEOFENCES, null, null, null, null, null, null)
            .use { it.toGeofences() }

    fun geofence(identifier: String): GeofenceRecord? =
        readableDatabase.query(
            TABLE_GEOFENCES, null, "identifier = ?", arrayOf(identifier), null, null, null
        ).use { it.toGeofences().firstOrNull() }

    fun removeGeofences(identifiers: List<String>): Int {
        if (identifiers.isEmpty()) return writableDatabase.delete(TABLE_GEOFENCES, null, null)
        val placeholders = identifiers.joinToString(",") { "?" }
        return writableDatabase.delete(
            TABLE_GEOFENCES, "identifier IN ($placeholders)", identifiers.toTypedArray()
        )
    }

    // -- Mapping -------------------------------------------------------------

    private fun LocationRecord.toValues() = ContentValues().apply {
        put("uuid", uuid)
        put("timestamp", timestamp)
        put("latitude", latitude)
        put("longitude", longitude)
        put("accuracy", accuracy)
        put("altitude", altitude)
        put("altitude_accuracy", altitudeAccuracy)
        put("speed", speed)
        put("speed_accuracy", speedAccuracy)
        put("heading", heading)
        put("heading_accuracy", headingAccuracy)
        put("activity_type", activityType)
        put("activity_confidence", activityConfidence)
        put("battery_charging", if (batteryIsCharging) 1 else 0)
        put("battery_level", batteryLevel)
        put("odometer", odometer)
        put("is_moving", if (isMoving) 1 else 0)
        put("is_sample", if (isSample) 1 else 0)
        put("geofence_identifier", geofenceIdentifier)
        put("geofence_action", geofenceAction)
        put("extras", extras)
        put("event", event)
        put("mock", if (mock) 1 else 0)
        put("locked", 0)
    }

    private fun GeofenceRecord.toValues() = ContentValues().apply {
        put("identifier", identifier)
        put("latitude", latitude)
        put("longitude", longitude)
        put("radius", radius)
        put("notify_on_entry", if (notifyOnEntry) 1 else 0)
        put("notify_on_exit", if (notifyOnExit) 1 else 0)
        put("notify_on_dwell", if (notifyOnDwell) 1 else 0)
        put("loitering_delay", loiteringDelay)
        put("extras", extras)
    }

    private fun Cursor.toRecords(): List<LocationRecord> = buildList {
        while (moveToNext()) {
            add(
                LocationRecord(
                    uuid = str("uuid")!!,
                    timestamp = long("timestamp"),
                    latitude = dbl("latitude")!!,
                    longitude = dbl("longitude")!!,
                    accuracy = flt("accuracy") ?: 0f,
                    altitude = dbl("altitude"),
                    altitudeAccuracy = flt("altitude_accuracy"),
                    speed = flt("speed"),
                    speedAccuracy = flt("speed_accuracy"),
                    heading = flt("heading"),
                    headingAccuracy = flt("heading_accuracy"),
                    activityType = str("activity_type") ?: "unknown",
                    activityConfidence = int("activity_confidence"),
                    batteryIsCharging = int("battery_charging") == 1,
                    batteryLevel = flt("battery_level") ?: -1f,
                    odometer = flt("odometer") ?: 0f,
                    isMoving = int("is_moving") == 1,
                    isSample = int("is_sample") == 1,
                    geofenceIdentifier = str("geofence_identifier"),
                    geofenceAction = str("geofence_action"),
                    extras = str("extras"),
                    event = str("event"),
                    mock = int("mock") == 1,
                )
            )
        }
    }

    private fun Cursor.toGeofences(): List<GeofenceRecord> = buildList {
        while (moveToNext()) {
            add(
                GeofenceRecord(
                    identifier = str("identifier")!!,
                    latitude = dbl("latitude")!!,
                    longitude = dbl("longitude")!!,
                    radius = flt("radius") ?: 0f,
                    notifyOnEntry = int("notify_on_entry") == 1,
                    notifyOnExit = int("notify_on_exit") == 1,
                    notifyOnDwell = int("notify_on_dwell") == 1,
                    loiteringDelay = int("loitering_delay"),
                    extras = str("extras"),
                )
            )
        }
    }

    private fun Cursor.str(name: String): String? =
        getColumnIndex(name).takeIf { it >= 0 && !isNull(it) }?.let { getString(it) }

    private fun Cursor.dbl(name: String): Double? =
        getColumnIndex(name).takeIf { it >= 0 && !isNull(it) }?.let { getDouble(it) }

    private fun Cursor.flt(name: String): Float? =
        getColumnIndex(name).takeIf { it >= 0 && !isNull(it) }?.let { getFloat(it) }

    private fun Cursor.int(name: String): Int =
        getColumnIndex(name).takeIf { it >= 0 && !isNull(it) }?.let { getInt(it) } ?: 0

    private fun Cursor.long(name: String): Long =
        getColumnIndex(name).takeIf { it >= 0 && !isNull(it) }?.let { getLong(it) } ?: 0L

    companion object {
        private const val DB_NAME = "expo_background_geolocation.db"
        private const val DB_VERSION = 3
        private const val TABLE_LOCATIONS = "locations"
        private const val TABLE_GEOFENCES = "geofences"

        @Volatile
        private var instance: LocationStore? = null

        fun get(context: Context): LocationStore =
            instance ?: synchronized(this) {
                instance ?: LocationStore(context).also { instance = it }
            }
    }
}
