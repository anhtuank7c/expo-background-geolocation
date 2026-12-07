import type { LocationFix, Presence } from '../../domain/entities';
import type {
  LocationHistoryRepository,
  PlaceRepository,
  PresenceBroadcaster,
  PresenceStore,
  UserRepository,
} from '../../domain/ports';

export interface IngestResult {
  readonly accepted: number;
}

/**
 * The core write path. A user's app uploads a batch of fixes
 * (expo-background-geolocation `batchSync`); the server appends them to history,
 * updates the user's presence from the newest fix, fans that presence out to the
 * user's friends, and turns any geofence crossing in the batch into a friend-
 * facing place event ("Alice arrived at Home").
 *
 * Privacy: in ghost mode the broadcast presence carries no coordinates, and
 * place events are suppressed — a paused user reveals nothing but "last seen".
 */
export class IngestLocationBatch {
  constructor(
    private readonly users: UserRepository,
    private readonly history: LocationHistoryRepository,
    private readonly presence: PresenceStore,
    private readonly places: PlaceRepository,
    private readonly broadcaster: PresenceBroadcaster,
  ) {}

  async execute(userId: string, fixes: readonly LocationFix[]): Promise<IngestResult> {
    if (fixes.length === 0) return { accepted: 0 };

    const stamped: LocationFix[] = fixes.map((fix) => ({ ...fix, userId }));
    await this.history.insertBatch(stamped);

    const user = await this.users.findById(userId);
    if (!user) return { accepted: stamped.length };

    const live = user.sharing === 'live';
    const newest = stamped.reduce((a, b) => (b.recordedAt > a.recordedAt ? b : a));

    // Store the true position regardless of mode (so returning to live restores
    // the last-known point). Hiding it from friends is done at the viewer
    // boundary — the serializer and the friends list — not in the stored row.
    const presence: Presence = {
      userId,
      coords: newest.coords,
      battery: newest.battery,
      isMoving: newest.isMoving,
      sharing: user.sharing,
      lastSeenAt: newest.recordedAt,
    };
    await this.presence.record(presence);
    this.broadcaster.publishPresence({ ...presence, name: user.name, color: user.color });

    if (live) await this.emitPlaceEvents(user.id, user.name, stamped);

    return { accepted: stamped.length };
  }

  private async emitPlaceEvents(
    userId: string,
    name: string,
    fixes: readonly LocationFix[],
  ): Promise<void> {
    for (const fix of fixes) {
      if (fix.event !== 'geofence' || !fix.geofenceId || !fix.geofenceAction) continue;
      const place = await this.places.findById(fix.geofenceId);
      if (!place || place.userId !== userId) continue; // only a user's own places
      this.broadcaster.publishPlaceEvent({
        userId,
        name,
        placeId: place.id,
        placeName: place.name,
        action: fix.geofenceAction === 'ENTER' ? 'arrive' : 'leave',
        at: fix.recordedAt,
      });
    }
  }
}
