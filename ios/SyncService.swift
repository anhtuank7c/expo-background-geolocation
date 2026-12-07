import Foundation
import UIKit

/**
 Uploads the queue to `config.url`.

 Unlike Android there is no WorkManager, so retries are our problem. The model:

 - A sync is wrapped in a `beginBackgroundTask` assertion so iOS does not
   suspend us mid-upload. That buys roughly 30 seconds, which is why batches are
   bounded.
 - Records are claimed before upload and deleted only on success, so a
   suspension mid-flight loses nothing — the next sync picks them up.
 - Failures are not retried on a timer. The next recorded location triggers the
   next attempt, which on a moving device is soon, and on a stationary device is
   exactly when you would not want radio traffic anyway.

 `URLSessionConfiguration.background` is the more robust option for large
 backlogs and is the natural next step — see the TODO below.
 */
final class SyncService {

  static let shared = SyncService()

  private let session: URLSession
  private var isSyncing = false
  private let lock = NSLock()

  private init() {
    let configuration = URLSessionConfiguration.default
    configuration.timeoutIntervalForRequest = 15
    configuration.timeoutIntervalForResource = 30
    configuration.allowsCellularAccess = true
    // TODO(background-session): switch to
    // URLSessionConfiguration.background(withIdentifier:) so uploads survive
    // suspension entirely. Requires a delegate that reattaches on launch and
    // handling `application(_:handleEventsForBackgroundURLSession:)`.
    session = URLSession(configuration: configuration)
  }

  func sync(
    config: Config,
    onHttp: @escaping (Bool, Int, String) -> Void,
    completion: (() -> Void)? = nil
  ) {
    guard let urlString = config.url, let url = URL(string: urlString) else {
      completion?()
      return
    }

    lock.lock()
    if isSyncing {
      lock.unlock()
      completion?()
      return
    }
    isSyncing = true
    lock.unlock()

    var assertion = UIBackgroundTaskIdentifier.invalid
    assertion = UIApplication.shared.beginBackgroundTask(withName: "expo-bggeo-sync") {
      // Expiration handler: iOS is about to suspend us regardless.
      UIApplication.shared.endBackgroundTask(assertion)
      assertion = .invalid
    }

    let finish = { [weak self] in
      self?.lock.lock()
      self?.isSyncing = false
      self?.lock.unlock()
      if assertion != .invalid {
        UIApplication.shared.endBackgroundTask(assertion)
      }
      completion?()
    }

    uploadNextBatch(url: url, config: config, onHttp: onHttp, finish: finish)
  }

  private func uploadNextBatch(
    url: URL,
    config: Config,
    onHttp: @escaping (Bool, Int, String) -> Void,
    finish: @escaping () -> Void
  ) {
    let store = LocationStore.shared
    let batchSize = config.batchSync ? config.maxBatchSize : 1
    let batch = store.claimBatch(limit: batchSize)
    guard !batch.isEmpty else { return finish() }

    var payload: [String: Any] = config.params.mapValues(\.value)
    let serialized = batch.map { templated($0, config) }
    payload[config.httpRootProperty] = config.batchSync ? serialized : serialized[0]

    guard let body = try? JSONSerialization.data(withJSONObject: payload) else {
      store.delete(uuids: batch.map(\.uuid))  // unserialisable: never going to work
      return finish()
    }

    var request = URLRequest(url: url)
    request.httpMethod = config.method
    // Per-request overrides so config changes take effect without rebuilding the
    // shared session. 0 keeps the session's default timeout.
    if config.httpTimeout > 0 { request.timeoutInterval = config.httpTimeout / 1000 }
    request.allowsCellularAccess = !config.disableAutoSyncOnCellular
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    config.headers.forEach { request.setValue($1, forHTTPHeaderField: $0) }
    // JWT/Bearer authorization. An explicit `headers` entry wins if it sets it.
    let setsAuth = config.headers.keys.contains { $0.caseInsensitiveCompare("Authorization") == .orderedSame }
    if !setsAuth, let auth = config.authorizationHeader() {
      request.setValue(auth, forHTTPHeaderField: "Authorization")
    }
    request.httpBody = body

    session.dataTask(with: request) { data, response, error in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? (error?.localizedDescription ?? "")
      let success = (200...299).contains(status)

      onHttp(success, status, text)

      if success {
        store.delete(uuids: batch.map(\.uuid))
        self.uploadNextBatch(url: url, config: config, onHttp: onHttp, finish: finish)
      } else if config.httpDropStatuses.contains(status) {
        // Permanent for this payload. Dropping beats wedging the queue behind
        // one poisoned record forever.
        store.delete(uuids: batch.map(\.uuid))
        self.uploadNextBatch(url: url, config: config, onHttp: onHttp, finish: finish)
      } else {
        // TODO(auth-refresh): slice 2 — on 401/403 with authorization.refreshUrl
        // set, POST Authorization.refreshBody, apply Authorization.extractTokens,
        // persist the new tokens, and retry this batch once before releasing. The
        // pure Authorization pieces are done and tested; only the async HTTP call
        // + persistence remain. Needs a server to verify.
        store.release(uuids: batch.map(\.uuid))
        finish()
      }
    }.resume()
  }

  /// The per-record body entry: a `locationTemplate` / `geofenceTemplate`-shaped
  /// JSON value when one is set and parses, else the canonical dictionary. A
  /// malformed template must never wedge the queue, so parse failures fall back.
  private func templated(_ record: LocationRecord, _ config: Config) -> Any {
    let template = (record.event == "geofence" && !config.geofenceTemplate.isEmpty)
      ? config.geofenceTemplate
      : config.locationTemplate
    guard !template.isEmpty else { return Serialization.locationDictionary(record) }
    let substituted = LocationTemplate.apply(template, Serialization.locationDictionary(record))
    guard let value = try? JSONSerialization.jsonObject(
      with: Data(substituted.utf8), options: .fragmentsAllowed
    ) else {
      return Serialization.locationDictionary(record)
    }
    return value
  }
}
