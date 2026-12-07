import {
  maskForViewers,
  type Friendship,
  type IncomingRequest,
  type Presence,
  type User,
} from '../../domain/entities';
import { ConflictError, NotFoundError, ValidationError } from '../../domain/errors';
import type {
  Clock,
  FriendshipRepository,
  IdGenerator,
  PresenceBroadcaster,
  PresenceStore,
  UserRepository,
} from '../../domain/ports';

export class SendFriendRequest {
  constructor(
    private readonly users: UserRepository,
    private readonly friendships: FriendshipRepository,
    private readonly broadcaster: PresenceBroadcaster,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(requesterId: string, addresseeHandle: string): Promise<void> {
    const addressee = await this.users.findByHandle(addresseeHandle.trim().toLowerCase());
    if (!addressee) throw new NotFoundError('user', addresseeHandle);
    if (addressee.id === requesterId) throw new ValidationError('cannot friend yourself');
    if (await this.friendships.areFriends(requesterId, addressee.id)) {
      throw new ConflictError('already friends');
    }

    const requester = await this.users.findById(requesterId);
    const friendship: Friendship = {
      id: this.ids.next(),
      requesterId,
      addresseeId: addressee.id,
      status: 'pending',
      createdAt: this.clock.now(),
    };
    try {
      await this.friendships.request(friendship);
    } catch {
      throw new ConflictError('a request between you two already exists');
    }

    this.broadcaster.notifyRequest(addressee.id, {
      requestId: friendship.id,
      fromHandle: requester?.handle,
      fromName: requester?.name,
    });
  }
}

export class AcceptFriendRequest {
  constructor(private readonly friendships: FriendshipRepository) {}

  execute(requestId: string, addresseeId: string): Promise<Friendship> {
    return this.friendships.accept(requestId, addresseeId);
  }
}

export class ListIncomingRequests {
  constructor(private readonly friendships: FriendshipRepository) {}

  execute(userId: string): Promise<IncomingRequest[]> {
    return this.friendships.incomingRequests(userId);
  }
}

export interface FriendWithPresence {
  readonly user: User;
  readonly presence: Presence | null;
}

/** The friends list with each friend's current presence — the map's initial data. */
export class ListFriends {
  constructor(
    private readonly users: UserRepository,
    private readonly friendships: FriendshipRepository,
    private readonly presence: PresenceStore,
  ) {}

  async execute(userId: string): Promise<FriendWithPresence[]> {
    const ids = await this.friendships.friendIds(userId);
    if (ids.length === 0) return [];

    const [friends, presences] = await Promise.all([
      this.users.findManyByIds(ids),
      this.presence.getMany(ids),
    ]);
    // Mask ghost friends' coordinates on the way out (same rule as the socket).
    const presenceById = new Map(presences.map((p) => [p.userId, maskForViewers(p)]));
    return friends.map((user) => ({ user, presence: presenceById.get(user.id) ?? null }));
  }
}
