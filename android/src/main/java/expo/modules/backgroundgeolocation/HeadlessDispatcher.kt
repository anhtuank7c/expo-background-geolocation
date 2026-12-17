package expo.modules.backgroundgeolocation

import android.content.Context
import android.util.Log
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import expo.modules.apploader.AppLoaderProvider
import expo.modules.apploader.HeadlessAppLoader
import expo.modules.core.interfaces.Consumer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Delivers events to a JS task when no React context is attached, i.e. the
 * process was started by a geofence broadcast or by boot and the app's UI has
 * never run.
 *
 * ## How it boots JS without an Activity
 *
 * The runtime is booted through expo-modules-core's own headless app loader
 * ([AppLoaderProvider] resolving the manifest-registered `react-native-headless`
 * loader, which is [expo.modules.adapters.react.apploader.RNHeadlessAppLoader]).
 * That is exactly what `expo-task-manager`'s `TaskService` uses, and it starts
 * the app's real `ReactHost`: no hand-rolled `ReactInstanceManager` reflection,
 * which is the part that breaks on every bridgeless/architecture change. Once
 * the context is live we hand the event to the public
 * [HeadlessJsTaskContext] (`com.facebook.react.jstasks`), which is a stable RN
 * API, not reflection.
 *
 * ## The two hazards, and how they are settled
 *
 *  1. [AppLoaderProvider.getLoader] can return null (it logs "Cannot initialize
 *     app loader" and swallows the cause). The null branch here just logs and
 *     returns: the event is already in SQLite (invariant #5), so nothing is
 *     lost, only the JS callback is skipped.
 *  2. Tearing down a shared `ReactHost` under live JS. [invalidateApp] is only
 *     called once no headless task remains, and `RNHeadlessAppLoader` itself
 *     only destroys the host when its `lifecycleState == BEFORE_CREATE`, i.e.
 *     when no Activity has taken ownership in the meantime. If the user opened
 *     the app mid-task, the host is left alone.
 *
 * Even with all this, persistence is unconditional: events are written to
 * SQLite before [TrackingController.emit] ever calls here, and `sync()` uploads
 * them, so **no data is lost** whether or not a JS task is registered or
 * completes. The headless task is a notification path, not the data path.
 *
 * Android-only: iOS reaches JS-less code through the background-relaunch app
 * delegate, not a headless runtime, so there is no twin for this file.
 */
object HeadlessDispatcher {

    private const val TAG = "ExpoBgGeo"

    /** Must match `HEADLESS_TASK_NAME` in `src/index.ts`. */
    private const val TASK_NAME = "ExpoBackgroundGeolocation"

    /** The loader registered by expo-modules-core in its manifest meta-data. */
    private const val LOADER_NAME = "react-native-headless"

    /** Our own scope key for the headless app record; used for invalidation. */
    private const val APP_SCOPE_KEY = "expo-background-geolocation.headless"

    /**
     * A ceiling so a task that crashes before signalling completion still
     * releases its native slot (RN auto-finishes on timeout). Well-behaved
     * tasks finish in milliseconds via `finishHeadlessTask`.
     */
    private const val TASK_TIMEOUT_MS = 30_000L

    private val nextId = AtomicInteger(0)

    // Our task id (the `_taskId` sent to JS) <-> the RN HeadlessJsTaskContext id.
    // We cannot inject RN's id into the bundle before startTask() returns it, so
    // we mint our own, carry it to JS, and map it back on completion.
    private val myToRn = ConcurrentHashMap<Int, Int>()
    private val rnToMy = ConcurrentHashMap<Int, Int>()

    @Volatile private var appRef: ReactApplication? = null
    @Volatile private var loaderRef: HeadlessAppLoader? = null
    @Volatile private var listenerRegistered = false

    /**
     * Boot (or reuse) the headless runtime and start a JS task carrying [event]
     * and [payload]. Safe to call from a broadcast receiver thread.
     */
    fun dispatch(context: Context, event: String, payload: Map<String, Any?>) {
        // TODO(headless-verify): exercise on a device. Kill the process, cross a
        // stationary/user fence (or reboot) with enableHeadless set, and confirm
        // the registered JS task runs and releases its slot. Compiles; not yet
        // run on hardware.
        val app = context.applicationContext as? ReactApplication
        if (app == null) {
            Log.w(TAG, "application is not a ReactApplication; headless event skipped (persisted)")
            return
        }
        val loader = AppLoaderProvider.getLoader(LOADER_NAME, context.applicationContext)
        if (loader == null) {
            // Hazard #1: loader could not be built. Already persisted; will sync.
            Log.w(TAG, "headless loader unavailable; event '$event' persisted, will sync")
            return
        }
        appRef = app
        loaderRef = loader

        val myId = nextId.incrementAndGet()
        val data = buildData(event, payload, myId)
        val start = Runnable { startTaskOnContext(myId, data, event) }

        loader.loadApp(
            context.applicationContext,
            HeadlessAppLoader.Params(APP_SCOPE_KEY, null),
            // alreadyRunning: the host is up; just start the task.
            Runnable { UiThreadUtil.runOnUiThread(start) },
            Consumer<Boolean> { success ->
                if (success) {
                    UiThreadUtil.runOnUiThread(start)
                } else {
                    Log.w(TAG, "headless app failed to load; event '$event' persisted, will sync")
                }
            },
        )
    }

    /**
     * Called from JS (via the module's `finishHeadlessTask`) in a `finally`, so
     * it runs even when the task throws. Releases the native slot for [myId] and
     * tears the runtime down if nothing else is pending.
     */
    fun finishTask(myId: Int): Boolean {
        val rnId = myToRn.remove(myId) ?: return false
        rnToMy.remove(rnId)
        val reactContext = currentReactContext() ?: return false
        UiThreadUtil.runOnUiThread {
            val taskContext = HeadlessJsTaskContext.getInstance(reactContext)
            if (taskContext.isTaskRunning(rnId)) {
                taskContext.finishTask(rnId)
            }
            maybeInvalidate()
        }
        return true
    }

    private fun startTaskOnContext(myId: Int, data: WritableMap, event: String) {
        val reactContext = currentReactContext()
        if (reactContext == null) {
            Log.w(TAG, "no react context after load; event '$event' persisted, will sync")
            return
        }
        try {
            val taskContext = HeadlessJsTaskContext.getInstance(reactContext)
            ensureListener(reactContext)
            val rnId = taskContext.startTask(
                HeadlessJsTaskConfig(TASK_NAME, data, TASK_TIMEOUT_MS, false),
            )
            myToRn[myId] = rnId
            rnToMy[rnId] = myId
            // Positive confirmation for the JS-less wake path: a start here plus
            // a prompt finish below means a registered task ran end to end. A
            // finish ~TASK_TIMEOUT_MS later instead means the task never ran (JS
            // bundle could not load, or no task registered) and RN timed it out.
            Log.d(TAG, "headless task started: event='$event' myId=$myId rnId=$rnId")
        } catch (e: Exception) {
            // startTask throws if the context was destroyed or (with
            // isAllowedInForeground=false) the app is foregrounded. Neither
            // should happen on the JS-less wake path, but if it does the record
            // is already persisted, so degrade quietly.
            Log.w(TAG, "headless startTask failed for '$event': ${e.message}")
        }
    }

    /**
     * Register one lifecycle listener per process. Its job is the timeout case:
     * when RN auto-finishes a task that never called `finishHeadlessTask`, clean
     * our maps and invalidate if idle.
     */
    private fun ensureListener(reactContext: ReactContext) {
        if (listenerRegistered) return
        synchronized(this) {
            if (listenerRegistered) return
            HeadlessJsTaskContext.getInstance(reactContext).addTaskEventListener(
                object : HeadlessJsTaskEventListener {
                    override fun onHeadlessJsTaskStart(taskId: Int) = Unit

                    override fun onHeadlessJsTaskFinish(taskId: Int) {
                        val myId = rnToMy.remove(taskId)
                        if (myId != null) {
                            myToRn.remove(myId)
                        }
                        Log.d(TAG, "headless task finished: rnId=$taskId myId=$myId")
                        maybeInvalidate()
                    }
                },
            )
            listenerRegistered = true
        }
    }

    /** Tear down the headless host once no task is pending. No-op if an Activity owns it. */
    private fun maybeInvalidate() {
        if (myToRn.isNotEmpty()) return
        val reactContext = currentReactContext() ?: return
        if (HeadlessJsTaskContext.getInstance(reactContext).hasActiveTasks()) return
        // RNHeadlessAppLoader.invalidateApp only destroys the host when no
        // Activity has taken it over (lifecycleState == BEFORE_CREATE).
        loaderRef?.invalidateApp(APP_SCOPE_KEY)
    }

    private fun currentReactContext(): ReactContext? = appRef?.reactHost?.currentReactContext

    /** Shape mirrors `HeadlessEvent` in `src/index.ts`: `{ name, params, _taskId }`. */
    private fun buildData(event: String, payload: Map<String, Any?>, myId: Int): WritableMap =
        Arguments.createMap().apply {
            putString("name", event)
            putMap("params", Arguments.makeNativeMap(payload))
            putInt("_taskId", myId)
        }
}
