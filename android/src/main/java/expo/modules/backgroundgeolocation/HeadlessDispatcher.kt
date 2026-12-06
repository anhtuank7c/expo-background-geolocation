package expo.modules.backgroundgeolocation

import android.content.Context
import android.util.Log

/**
 * Delivers events to a JS task when no React context is attached — i.e. the
 * process was started by a geofence broadcast or by boot, and the app's UI has
 * never run.
 *
 * ## Status: integration point, not finished
 *
 * The mechanism to use is expo-modules-core's own headless app loader
 * (`expo.modules.apploader.AppLoaderProvider` → `HeadlessAppLoader`), which is
 * exactly what `expo-task-manager`'s `TaskService` uses internally to boot a JS
 * runtime with no Activity. Reimplementing React Native's
 * `HeadlessJsTaskContext` plumbing by hand — as the RN libraries in this space
 * do — is several hundred lines of reflection and breaks on every
 * bridgeless/architecture change.
 *
 * Two things must be settled before wiring it up, and both are version-specific
 * enough that guessing would be worse than leaving it explicit:
 *
 *  1. `AppLoaderProvider.getLoader(context)` can return null (it logs "Cannot
 *     initialize app loader" and swallows the cause), so the null branch must
 *     degrade gracefully rather than crash the broadcast.
 *  2. `invalidateApp` tears down a shared ReactHost when the task finishes,
 *     which can close native resources under live JS if the Activity started in
 *     the meantime. Check the installed expo-modules-core before relying on the
 *     default lifecycle.
 *
 * Until then: events are persisted to SQLite regardless (see
 * [TrackingController.apply]), and `sync()` uploads them, so **no data is lost
 * while this is unimplemented** — only the `registerHeadlessTask` JS callback
 * does not fire.
 */
object HeadlessDispatcher {

    private const val TASK_NAME = "ExpoBackgroundGeolocation"

    fun dispatch(context: Context, event: String, payload: Map<String, Any?>) {
        Log.d(
            "ExpoBgGeo",
            "headless event '$event' not dispatched to JS (HeadlessDispatcher unimplemented); " +
                "record is persisted and will sync"
        )
        // TODO(headless): resolve the loader and start the task.
        //
        //   val loader = AppLoaderProvider.getLoader(context) ?: return
        //   val taskId = nextTaskId()
        //   loader.loadApp(context, Params(TASK_NAME), { /* onComplete */ }) { reactContext ->
        //       val bundle = Arguments.makeNativeMap(payload + ("_taskId" to taskId))
        //       HeadlessJsTaskContext.getInstance(reactContext)
        //           .startTask(HeadlessJsTaskConfig(TASK_NAME, bundle, TASK_TIMEOUT_MS, true))
        //   }
        //
        // finishHeadlessTask(taskId) from JS then calls
        // HeadlessJsTaskContext.finishTask(taskId) and, once no tasks remain,
        // loader.invalidateApp(context).
    }

    fun finishTask(taskId: Int): Boolean {
        // TODO(headless): see dispatch().
        return false
    }
}
