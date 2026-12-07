package expo.modules.backgroundgeolocation

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.net.HttpURLConnection
import java.net.URL

/**
 * Uploads the queue to `config.url`.
 *
 * Runs in WorkManager rather than inline so that:
 *  - a failed upload retries with backoff after the process dies,
 *  - uploads wait for connectivity instead of burning battery on retries,
 *  - the work survives the foreground service being killed.
 *
 * Records are claimed (locked) before upload and deleted only on success, so a
 * crash mid-flight never loses or duplicates a location.
 */
class SyncWorker(context: Context, params: WorkerParameters) :
    CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        TrackingController.requireInit(applicationContext)
        val config = TrackingController.currentConfig()
        val url = config.url ?: return@withContext Result.success()
        val store = LocationStore.get(applicationContext)

        val batchSize = if (config.batchSync) config.maxBatchSize else 1
        var uploaded = 0

        while (true) {
            val batch = store.claimBatch(batchSize)
            if (batch.isEmpty()) break

            val outcome = runCatching { post(url, config, batch) }.getOrElse { error ->
                store.release(batch.map { it.uuid })
                TrackingController.emit(
                    "http",
                    mapOf(
                        "success" to false,
                        "status" to 0,
                        "responseText" to (error.message ?: "network error")
                    )
                )
                // Transient: let WorkManager back off and try again.
                return@withContext Result.retry()
            }

            TrackingController.emit(
                "http",
                mapOf(
                    "success" to outcome.success,
                    "status" to outcome.status,
                    "responseText" to outcome.body,
                )
            )

            when {
                outcome.success -> {
                    store.delete(batch.map { it.uuid })
                    uploaded += batch.size
                }
                // TODO(auth-refresh): slice 2 — when status is 401/403 and an
                // authorization.refreshUrl is set, POST Authorization.refreshBody
                // to it, apply Authorization.extractTokens, persist via
                // Config.save, and retry this batch once before releasing. The
                // pure pieces (Authorization) are done and unit-tested; only the
                // HTTP call + persistence remain. It needs a server to verify.
                // Permanent failure for this payload: dropping beats retrying
                // forever and wedging the queue behind one poisoned record.
                outcome.status in config.httpDropStatuses -> {
                    store.delete(batch.map { it.uuid })
                }
                else -> {
                    store.release(batch.map { it.uuid })
                    return@withContext Result.retry()
                }
            }

            if (!config.batchSync && uploaded >= MAX_SINGLE_UPLOADS_PER_RUN) break
        }

        Result.success()
    }

    /**
     * The per-record body entry: a `locationTemplate` / `geofenceTemplate`-shaped
     * JSON value when one is set and parses, else the canonical location JSON.
     * A malformed template must never wedge the queue, so parse failures fall
     * back rather than throw.
     */
    private fun templated(record: LocationRecord, config: Config): Any {
        val template = if (record.event == "geofence" && config.geofenceTemplate.isNotBlank()) {
            config.geofenceTemplate
        } else {
            config.locationTemplate
        }
        if (template.isBlank()) return Serialization.locationToJson(record)
        return runCatching {
            JSONTokener(LocationTemplate.apply(template, Serialization.locationToMap(record)))
                .nextValue()
        }.getOrElse { Serialization.locationToJson(record) }
    }

    private data class HttpOutcome(val success: Boolean, val status: Int, val body: String)

    private fun post(url: String, config: Config, batch: List<LocationRecord>): HttpOutcome {
        val payload = JSONObject().apply {
            config.params.forEach { (key, value) -> put(key, Serialization.toJsonValue(value)) }
            val locations = batch.map { templated(it, config) }
            if (config.batchSync) {
                put(config.httpRootProperty, JSONArray(locations))
            } else {
                put(config.httpRootProperty, locations.first())
            }
        }

        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = config.method
            doOutput = true
            // An explicit httpTimeout applies to both phases; 0 keeps the
            // built-in connect/read defaults.
            connectTimeout = if (config.httpTimeout > 0) config.httpTimeout.toInt() else CONNECT_TIMEOUT_MS
            readTimeout = if (config.httpTimeout > 0) config.httpTimeout.toInt() else READ_TIMEOUT_MS
            setRequestProperty("Content-Type", "application/json")
            config.headers.forEach { (key, value) -> setRequestProperty(key, value) }
            // JWT/Bearer authorization. Explicit `headers` win if they also set it.
            if (!config.headers.keys.any { it.equals("Authorization", ignoreCase = true) }) {
                config.authorizationHeader()?.let { setRequestProperty("Authorization", it) }
            }
        }

        return try {
            connection.outputStream.use { it.write(payload.toString().toByteArray()) }
            val status = connection.responseCode
            val body = runCatching {
                (if (status in 200..299) connection.inputStream else connection.errorStream)
                    ?.bufferedReader()?.use { it.readText() } ?: ""
            }.getOrDefault("")
            HttpOutcome(success = status in 200..299, status = status, body = body)
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        private const val WORK_NAME = "expo-background-geolocation-sync"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 30_000

        /** Guard against a huge backlog monopolising one worker run. */
        private const val MAX_SINGLE_UPLOADS_PER_RUN = 50

        fun enqueue(context: Context) {
            // disableAutoSyncOnCellular maps to WorkManager's UNMETERED network
            // constraint, which the OS enforces — no manual reachability checks.
            TrackingController.requireInit(context)
            val networkType =
                if (TrackingController.currentConfig().disableAutoSyncOnCellular) NetworkType.UNMETERED
                else NetworkType.CONNECTED
            val request = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(networkType)
                        .build()
                )
                .build()
            WorkManager.getInstance(context)
                .enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }
    }
}
