import type { Presence, SharingMode } from '../../domain/entities';
import { NotFoundError } from '../../domain/errors';
import type { Clock, PresenceBroadcaster, PresenceStore, UserRepository } from '../../domain/ports';

/**
 * Flip a user between live and ghost sharing. Changing it immediately updates
 * their presence (ghost nulls the coordinates) and pushes it to friends, so the
 * map reflects the choice at once rather than at the next location fix.
 */
export class SetSharingMode {
  constructor(
    private readonly users: UserRepository,
    private readonly presence: PresenceStore,
    private readonly broadcaster: PresenceBroadcaster,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, mode: SharingMode): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('user', userId);

    await this.users.setSharing(userId, mode);

    const last = await this.presence.get(userId);
    // Keep the true last-known position stored in both modes; ghost masking
    // happens at the viewer boundary, so going live restores the point at once.
    const next: Presence = {
      userId,
      coords: last?.coords ?? null,
      battery: last?.battery ?? null,
      isMoving: last?.isMoving ?? false,
      sharing: mode,
      lastSeenAt: this.clock.now(),
    };
    await this.presence.record(next);
    this.broadcaster.publishPresence({ ...next, name: user.name, color: user.color });
  }
}
