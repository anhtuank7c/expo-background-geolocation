import CoreLocation
import Foundation

/**
 The iOS 17+ location driver: `CLLocationUpdate.liveUpdates` held open by a
 `CLBackgroundActivitySession`.

 ## ⚠️ Written but UNVERIFIED on device

 This path compiles on the simulator but its defining behaviours — liveUpdates
 pausing itself while stationary and resuming on its own, the background session
 keeping delivery alive while suspended, and relaunch of a terminated app — are
 not exercisable on a simulator. It must be driven on a physical iPhone (iOS 17+)
 before anything claims it works. See `TODO(live-verify)` below and the roadmap.

 ## Why it exists

 On iOS 17+ the platform owns pause/resume with sensor data we don't have, so
 the state machine demotes from *hardware controller* to *policy*: it still runs
 the odometer, persistence, sync and motion-change emission, but it no longer
 decides when the GPS turns on and off. `TrackingController` wires that demotion
 (`MotionStateMachine.setPlatformManagesMotion(true)`), ignores the machine's
 `start/stop/stationary` hardware effects, and lets this driver's stationary
 signals drive `onPlatformStationary` instead of the software stop-timer.

 ## Notes

 - liveUpdates has **no** `distanceFilter`, so the elastic filter is applied in
   software here by dropping fixes closer than the effective filter.
 - Delivery is pushed through `LocationDriverDelegate`, hopped to the main queue
   to match where the Legacy `CLLocationManagerDelegate` path already runs.
 - Significant-change is a no-op: liveUpdates relaunches a terminated app itself,
   which is the job the significant-change backstop does on the Legacy tier.
 - On iOS 18+ a `CLServiceSession(.always)` is held alongside the background
   session (roadmap M1 slice 3). It is the authorization mechanism that lets
   `liveUpdates` keep delivering in the background and relaunch the app; without
   it, iOS 18 withholds background delivery. See `startUpdates` for why creating
   it on a background relaunch is valid despite the "foreground-start" rule.
 */
@available(iOS 17.0, *)
final class LiveUpdatesDriver: LocationDriver {

  weak var driverDelegate: LocationDriverDelegate?

  private var updatesTask: Task<Void, Never>?
  private var backgroundSession: CLBackgroundActivitySession?
  /// Invalidation closure for the iOS 18+ `CLServiceSession(.always)`. Stored as
  /// a closure so the iOS-18-only type is never a stored property on this
  /// iOS-17-available class.
  private var invalidateServiceSession: (() -> Void)?

  private var liveConfiguration: CLLocationUpdate.LiveConfiguration = .default
  /// Software distance filter (metres); liveUpdates has none of its own.
  private var distanceFilter: Double = 0
  private var lastAccepted: CLLocation?
  private var wasStationary = false

  func startUpdates(config: Config, distanceFilter: Double) {
    // Picked up even when already running, so an elastic-filter change takes
    // effect without restarting the session.
    self.distanceFilter = max(0, distanceFilter)
    self.liveConfiguration = Self.liveConfiguration(for: config.activityType)

    guard updatesTask == nil else { return }  // idempotent: already streaming

    // Without a background session, liveUpdates is suspended the moment the app
    // backgrounds. One session covers the whole tracking session.
    backgroundSession = CLBackgroundActivitySession()

    // iOS 18+: hold a CLServiceSession(.always) for the whole tracking session.
    // It declares the app's ongoing intent to use Always authorization, which
    // iOS 18 requires for liveUpdates to keep delivering — and to relaunch us —
    // in the background.
    //
    // The "CLServiceSession(.always) can only be *started* in the foreground"
    // rule is about the authorization *prompt*: creating a session when Always
    // is ALREADY granted does not prompt and is valid in the background. We only
    // reach startUpdates with a tracking session active — a fresh start() runs in
    // the foreground, and a background relaunch happens only when a prior session
    // (hence Always) existed — so the session is always created against
    // already-granted Always. This is why slice 3's relaunch path is safe.
    if #available(iOS 18.0, *), invalidateServiceSession == nil {
      let session = CLServiceSession(authorization: .always)
      invalidateServiceSession = { session.invalidate() }
    }

    let configuration = liveConfiguration
    updatesTask = Task { [weak self] in
      do {
        for try await update in CLLocationUpdate.liveUpdates(configuration) {
          if Task.isCancelled { return }
          self?.handle(update)
        }
      } catch {
        self?.deliver { $0.locationDriver($1, didFailWithCode: 0, message: error.localizedDescription) }
      }
    }
  }

  func stopUpdates() {
    updatesTask?.cancel()
    updatesTask = nil
    backgroundSession?.invalidate()
    backgroundSession = nil
    invalidateServiceSession?()
    invalidateServiceSession = nil
    lastAccepted = nil
    wasStationary = false
  }

  // liveUpdates performs its own terminated-app relaunch; no separate backstop.
  func startSignificantChangeMonitoring() {}
  func stopSignificantChangeMonitoring() {}

  // MARK: - Update handling

  private func handle(_ update: CLLocationUpdate) {
    // The explicit authorization flags on CLLocationUpdate are iOS 18+. On iOS
    // 17 authorization is the host CLLocationManager's concern (liveUpdates
    // simply yields no locations if denied), so this check is gated.
    if #available(iOS 18.0, *), update.authorizationDenied {
      deliver { $0.locationDriver($1, didFailWithCode: 1, message: "Location authorization denied") }
      return
    }

    // TODO(live-verify): confirm on a physical iPhone that `isStationary` fires
    // on a real stop and that a location-bearing update follows on resume — the
    // whole moving↔stationary demotion rests on this signal, and the simulator
    // never produces it.
    if update.isStationary {
      if !wasStationary {
        wasStationary = true
        deliver { $0.locationDriver($1, didObservePlatformStationary: true) }
      }
      return
    }

    guard let location = update.location else { return }

    // A fix after a stationary stretch means the platform resumed us.
    if wasStationary {
      wasStationary = false
      deliver { $0.locationDriver($1, didObservePlatformStationary: false) }
    }

    // Software distance filter: drop fixes closer than the effective filter.
    if let last = lastAccepted, distanceFilter > 0,
       location.distance(from: last) < distanceFilter {
      return
    }
    lastAccepted = location
    deliver { $0.locationDriver($1, didUpdate: location) }
  }

  /// Deliver on the main queue, where the Legacy delegate path already runs.
  /// `LocationDriverDelegate` is `@MainActor`; the hop to the main queue is what
  /// makes `MainActor.assumeIsolated` valid here.
  private func deliver(
    _ body: @escaping @MainActor (LocationDriverDelegate, LocationDriver) -> Void
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self, let delegate = self.driverDelegate else { return }
      MainActor.assumeIsolated { body(delegate, self) }
    }
  }

  private static func liveConfiguration(
    for activityType: String
  ) -> CLLocationUpdate.LiveConfiguration {
    switch activityType {
    case "automotiveNavigation": return .automotiveNavigation
    case "fitness": return .fitness
    case "otherNavigation": return .otherNavigation
    case "airborne": return .airborne
    default: return .default
    }
  }
}
