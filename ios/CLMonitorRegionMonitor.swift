import CoreLocation
import Foundation

/**
 The iOS 17+ region monitor: user geofences over `CLMonitor`, the modern
 replacement for `CLLocationManager`'s `CLCircularRegion` monitoring.

 ## ⚠️ Written but UNVERIFIED on device

 This compiles on the simulator but its defining behaviour — a boundary event
 actually firing when the device crosses a fence, in the background, after the
 documented 3–5 minute (worse on the simulator) latency — is not exercisable
 here. It must be driven on a physical iPhone (iOS 17+) before anything claims
 it works. See `TODO(live-verify)` and the roadmap.

 ## Why it exists

 `GeofenceEngine` (the Legacy conformer) stays on `CLCircularRegion` for iOS
 16.4–. On iOS 17+ Apple moved region monitoring to `CLMonitor`, and the stop
 detection that armed the *stationary* region is owned by `liveUpdates` there
 (see `LiveUpdatesDriver`), so on the modern tier this type only ever monitors
 **user** geofences. `setStationaryRegion`/`clearStationaryRegion` are still
 implemented for protocol completeness, but `TrackingController.apply(_:)` skips
 them on the managed tier.

 ## CLMonitor gotchas respected here (roadmap M1)

 - **The name must be letters and digits only.** An underscore/dot/hyphen/space
   makes `CLMonitor(_:)` throw `NSInternalInconsistencyException("Monitor name is
   not valid")` and crash the app (undocumented; device-confirmed iOS 17/18+).
 - **One long-lived named monitor.** Recreating a monitor with the same name too
   soon crashes ("Monitor named … is already in use"). The monitor is created
   once, lazily, and never torn down for the process lifetime. The creation is
   guarded against actor reentrancy (the `await CLMonitor(name)` suspension point
   is exactly where two racing callers would otherwise each make one).
 - **Subscribe to `events` exactly once.** The single subscription is started
   alongside creation and never restarted.
 - **20-condition cap.** One slot is reserved for the stationary region, matching
   the Legacy engine; past the cap, extra geofences are dropped with a warning
   (full paging is `TODO(paging)`, roadmap item 2).
 - `CLMonitor` has **no per-condition entry/exit filter** (unlike
   `CLCircularRegion.notifyOnEntry/Exit`), so satisfied→ENTER / unsatisfied→EXIT
   is filtered here against each geofence's own flags.

 Boundary events are delivered out of band through `RegionMonitorDelegate`,
 hopped to the main queue to match where the Legacy `CLLocationManagerDelegate`
 path already delivers (`TrackingController.onRegionEnter/onRegionExit`).
 */
@available(iOS 17.0, *)
final class CLMonitorRegionMonitor: RegionMonitor {

  weak var delegate: RegionMonitorDelegate?

  /// All `CLMonitor` interaction is funneled through this actor, which serialises
  /// creation, add/remove and the single `events` subscription.
  ///
  /// The name must be **letters and digits only**: CoreLocation throws
  /// `NSInternalInconsistencyException("Monitor name is not valid")` when the
  /// `CLMonitor(_:)` name contains an underscore, dot, hyphen or space. This is
  /// undocumented by Apple but reproduces on device (iOS 17/18+) and crashed the
  /// app at launch with the previous name `__expo_bg_geo_monitor__`.
  private let core = Core(name: "ExpoBackgroundGeolocationMonitor")

  init() {
    // Forward the actor's boundary stream to the delegate. The stream is
    // Sendable and captured directly; `self` is only ever touched through
    // optional chaining, never bound strong across the await (same posture as
    // LiveUpdatesDriver), so the Task closure captures nothing non-Sendable.
    let boundaries = core.boundaries
    Task { [weak self] in
      for await (identifier, isInside) in boundaries {
        self?.forward(identifier: identifier, isInside: isInside)
      }
    }
  }

  private func forward(identifier: String, isInside: Bool) {
    // Hop to the main queue, where the Legacy delegate path already delivers.
    // `RegionMonitorDelegate` is `@MainActor`; the hop is what makes
    // `MainActor.assumeIsolated` valid here.
    DispatchQueue.main.async { [weak self] in
      guard let self, let delegate = self.delegate else { return }
      MainActor.assumeIsolated {
        if isInside {
          delegate.regionMonitor(self, didEnter: identifier)
        } else {
          delegate.regionMonitor(self, didExit: identifier)
        }
      }
    }
  }

  // RegionMonitor is a synchronous surface; each call hands off to the actor.
  // Ordering between these hand-offs is preserved by the actor's serial executor.

  func setStationaryRegion(latitude: Double, longitude: Double, radius: Double) {
    Task { await core.setStationary(latitude: latitude, longitude: longitude, radius: radius) }
  }

  func clearStationaryRegion() {
    Task { await core.clearStationary() }
  }

  func sync(_ records: [GeofenceRecord]) {
    Task { await core.sync(records) }
  }

  func remove(identifiers: [String]) {
    Task { await core.remove(identifiers) }
  }

  func removeAll() {
    Task { await core.removeAll() }
  }

  func teardown() {
    Task { await core.teardown() }
  }

  // MARK: - Serial owner of the CLMonitor

  @available(iOS 17.0, *)
  private actor Core {

    let boundaries: AsyncStream<(String, Bool)>
    private let yield: AsyncStream<(String, Bool)>.Continuation

    private let name: String
    private var monitor: CLMonitor?
    /// In-flight creation, so a reentrant caller during the `await CLMonitor(name)`
    /// suspension awaits the same instance instead of making a second one.
    private var creating: Task<CLMonitor, Never>?
    private var eventsTask: Task<Void, Never>?

    /// User geofences currently monitored, so satisfied/unsatisfied transitions
    /// can be filtered by each fence's notify flags.
    private var records: [String: GeofenceRecord] = [:]
    /// Last delivered inside/outside state per identifier, so only real changes
    /// are forwarded (CLMonitor is transition-driven, but re-adds can repeat).
    private var lastInside: [String: Bool] = [:]

    init(name: String) {
      self.name = name
      (boundaries, yield) = AsyncStream.makeStream()
    }

    private func ensureMonitor() async -> CLMonitor {
      if let monitor { return monitor }
      if let creating { return await creating.value }
      let name = self.name
      let task = Task { await CLMonitor(name) }
      creating = task
      let created = await task.value
      monitor = created
      startEventsLoop(on: created)
      creating = nil
      return created
    }

    private func startEventsLoop(on monitor: CLMonitor) {
      eventsTask = Task { [weak self] in
        do {
          for try await event in await monitor.events {
            await self?.handle(event)
          }
        } catch {
          // The events sequence ended or errored; nothing actionable. A new
          // add() does not resubscribe — the loop above stays the only one.
        }
      }
    }

    private func handle(_ event: CLMonitor.Event) {
      let id = event.identifier
      // Past the condition cap, iOS 17.2+ reports the surplus as `.unmonitored`
      // rather than monitoring them (the roadmap's "20-region cap" gotcha). Not a
      // boundary crossing; log it so the silent drop is at least observable.
      if #available(iOS 17.2, *), event.state == .unmonitored {
        NSLog("[ExpoBgGeo] geofence '%@' is unmonitored (region cap exceeded).", id)
        return
      }
      let isInside: Bool
      switch event.state {
      case .satisfied: isInside = true
      case .unsatisfied: isInside = false
      default: return  // .unknown (and .unmonitored on <17.2, future states)
      }

      if lastInside[id] == isInside { return }
      lastInside[id] = isInside

      if let record = records[id] {
        // User geofence: honour its own entry/exit flags.
        if isInside, !record.notifyOnEntry { return }
        if !isInside, !record.notifyOnExit { return }
      } else {
        // Stationary region (or an unknown id): EXIT only, matching the Legacy
        // CLCircularRegion that sets notifyOnEntry=false / notifyOnExit=true.
        if isInside { return }
      }
      yield.yield((id, isInside))
    }

    // MARK: Mutations

    func setStationary(latitude: Double, longitude: Double, radius: Double) async {
      let monitor = await ensureMonitor()
      let id = GeofenceEngine.stationaryIdentifier
      await monitor.remove(id)  // replace any prior stationary condition
      let condition = CLMonitor.CircularGeographicCondition(
        center: CLLocationCoordinate2D(latitude: latitude, longitude: longitude),
        radius: radius
      )
      // The fence is placed around where we just stopped, so we start inside it;
      // assume satisfied so only the EXIT (leaving) fires, never a spurious ENTER.
      lastInside[id] = true
      await monitor.add(condition, identifier: id, assuming: .satisfied)
    }

    func clearStationary() async {
      guard let monitor else { return }
      let id = GeofenceEngine.stationaryIdentifier
      await monitor.remove(id)
      lastInside[id] = nil
    }

    func sync(_ incoming: [GeofenceRecord]) async {
      let monitor = await ensureMonitor()
      // 20-condition cap, one slot reserved for the stationary region.
      let cap = GeofenceEngine.maxMonitoredRegions - 1
      let monitorable = Array(incoming.prefix(cap))
      if incoming.count > monitorable.count {
        NSLog(
          "[ExpoBgGeo] %d geofences requested but iOS monitors at most %d; %d are not active.",
          incoming.count, cap, incoming.count - monitorable.count
        )
      }

      // Drop user conditions that are no longer requested (keep the stationary one).
      let keep = Set(monitorable.map(\.identifier))
      for id in records.keys where !keep.contains(id) {
        await monitor.remove(id)
        records[id] = nil
        lastInside[id] = nil
      }

      for record in monitorable {
        records[record.identifier] = record
        let condition = CLMonitor.CircularGeographicCondition(
          center: CLLocationCoordinate2D(
            latitude: record.latitude, longitude: record.longitude
          ),
          radius: record.radius
        )
        // Assume outside on (re)registration: entering later fires ENTER, and no
        // event is emitted just for adding a fence we are already outside of.
        if lastInside[record.identifier] == nil { lastInside[record.identifier] = false }
        await monitor.add(
          condition, identifier: record.identifier, assuming: .unsatisfied
        )
      }
    }

    func remove(_ identifiers: [String]) async {
      guard let monitor else { return }
      for id in identifiers {
        await monitor.remove(id)
        records[id] = nil
        lastInside[id] = nil
      }
    }

    func removeAll() async {
      guard let monitor else { return }
      // Remove every user geofence, leaving the stationary region intact.
      for id in records.keys {
        await monitor.remove(id)
        lastInside[id] = nil
      }
      records.removeAll()
    }

    func teardown() async {
      // Reconnect to the durable named monitor even if this process never created
      // one (a background relaunch while tracking is disabled): the registration
      // we need to clear lives in CoreLocation's store, keyed by name, not in this
      // process. ensureMonitor() reconnects without the "already in use" crash,
      // which only fires for two LIVE instances of one name in the same process.
      let monitor = await ensureMonitor()
      // monitoredIdentifiers is what iOS ACTUALLY holds — user fences, the
      // stationary region, and anything a prior process left behind — so this is
      // robust against in-memory drift between `records` and the real store.
      let ids = await monitor.identifiers
      for id in ids {
        await monitor.remove(id)
      }
      // Drop the live events subscription and the instance. With no conditions
      // and no subscription, iOS stops treating us as a background-location
      // client, so the indicator goes dark and a force-quit app is not relaunched.
      eventsTask?.cancel()
      eventsTask = nil
      self.monitor = nil
      records.removeAll()
      lastInside.removeAll()
    }
  }
}
