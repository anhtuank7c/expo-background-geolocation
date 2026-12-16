package expo.modules.backgroundgeolocation

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Conversions between Android types, JSON (used for native-side persistence and
 * HTTP) and the plain Maps that the Expo Modules bridge marshals to JS.
 *
 * Expo Modules accepts `Map<String, Any?>` directly, which is why there is no
 * WritableMap equivalent here.
 */
object Serialization {

    private val iso8601: SimpleDateFormat
        get() = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }

    fun isoTimestamp(millis: Long): String = iso8601.format(Date(millis))

    // -- Android Location -> our wire shape ---------------------------------

    fun locationToMap(record: LocationRecord): Map<String, Any?> = buildMap {
        put("uuid", record.uuid)
        put("timestamp", isoTimestamp(record.timestamp))
        put("age", System.currentTimeMillis() - record.timestamp)
        put("coords", buildMap {
            put("latitude", record.latitude)
            put("longitude", record.longitude)
            put("accuracy", record.accuracy)
            put("altitude", record.altitude)
            put("altitudeAccuracy", record.altitudeAccuracy)
            put("speed", record.speed)
            put("speedAccuracy", record.speedAccuracy)
            put("heading", record.heading)
            put("headingAccuracy", record.headingAccuracy)
        })
        put("activity", buildMap {
            put("type", record.activityType)
            put("confidence", record.activityConfidence)
        })
        put("battery", buildMap {
            put("isCharging", record.batteryIsCharging)
            put("level", record.batteryLevel)
        })
        put("odometer", record.odometer)
        put("isMoving", record.isMoving)
        put("sample", record.isSample)
        if (record.mock) put("mock", true)
        record.event?.let { put("event", it) }
        record.geofenceIdentifier?.let { id ->
            put("geofence", buildMap {
                put("identifier", id)
                put("action", record.geofenceAction)
                put("extras", jsonToMap(record.extras?.let { JSONObject(it) }))
            })
        }
        // Config-level extras (constant metadata on every location) are the base;
        // per-record extras win on key conflicts. Read from the live config so no
        // serializer call site changes. enableTimestampMeta adds raw clocks.
        val config = TrackingController.currentConfig()
        val recordExtras = record.extras?.let { jsonToMap(JSONObject(it)) } ?: emptyMap()
        val mergedExtras = config.extras + recordExtras
        if (mergedExtras.isNotEmpty()) put("extras", mergedExtras)
        if (config.enableTimestampMeta) {
            put("timestampMeta", buildMap {
                put("time", record.timestamp)
                put("systemTime", System.currentTimeMillis())
            })
        }
    }

    fun locationToJson(record: LocationRecord): JSONObject =
        mapToJson(locationToMap(record))

    // -- JSON helpers --------------------------------------------------------

    fun toJsonValue(value: Any?): Any = when (value) {
        null -> JSONObject.NULL
        is Map<*, *> -> mapToJson(value.entries.associate { it.key.toString() to it.value })
        is List<*> -> listToJson(value)
        is Array<*> -> listToJson(value.toList())
        else -> value
    }

    fun mapToJson(map: Map<String, Any?>?): JSONObject {
        val json = JSONObject()
        map?.forEach { (key, value) -> json.put(key, toJsonValue(value)) }
        return json
    }

    fun listToJson(list: List<Any?>?): JSONArray {
        val array = JSONArray()
        list?.forEach { array.put(toJsonValue(it)) }
        return array
    }

    fun jsonToMap(json: JSONObject?): Map<String, Any?> {
        if (json == null) return emptyMap()
        val out = mutableMapOf<String, Any?>()
        for (key in json.keys()) {
            out[key] = when (val value = json.get(key)) {
                JSONObject.NULL -> null
                is JSONObject -> jsonToMap(value)
                is JSONArray -> jsonToList(value)
                else -> value
            }
        }
        return out
    }

    fun jsonToList(array: JSONArray?): List<Any?> {
        if (array == null) return emptyList()
        return (0 until array.length()).map { index ->
            when (val value = array.get(index)) {
                JSONObject.NULL -> null
                is JSONObject -> jsonToMap(value)
                is JSONArray -> jsonToList(value)
                else -> value
            }
        }
    }

    fun jsonToStringMap(json: JSONObject?): Map<String, String> {
        if (json == null) return emptyMap()
        return json.keys().asSequence()
            .filterNot { json.isNull(it) }
            .associateWith { json.optString(it, "") }
    }

    fun jsonToIntList(array: JSONArray?): List<Int> {
        if (array == null) return emptyList()
        return (0 until array.length()).map { array.optInt(it) }
    }

    // -- Geofence ------------------------------------------------------------

    fun geofenceToMap(g: GeofenceRecord): Map<String, Any?> = buildMap {
        put("identifier", g.identifier)
        put("latitude", g.latitude)
        put("longitude", g.longitude)
        put("radius", g.radius)
        put("notifyOnEntry", g.notifyOnEntry)
        put("notifyOnExit", g.notifyOnExit)
        put("notifyOnDwell", g.notifyOnDwell)
        put("loiteringDelay", g.loiteringDelay)
        put("extras", jsonToMap(g.extras?.let { JSONObject(it) }))
    }
}
