import type {
  Friendship,
  IncomingRequest,
  LocationFix,
  Place,
  Presence,
  PresenceUpdate,
  PlaceEvent,
  SharingMode,
  User,
} from './entities';

/**
 * Outbound ports. The application layer depends only on these; Postgres / Redis
 * / Socket.IO adapters implement them and are wired in the composition root.
 */

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByHandle(handle: string): Promise<User | null>;
  findManyByIds(ids: string[]): Promise<User[]>;
  create(user: User): Promise<void>;
  setSharing(id: string, mode: SharingMode): Promise<void>;
}

export interface FriendshipRepository {
  /** Create a pending request (idempotent-ish: rejects a duplicate pair). */
  request(friendship: Friendship): Promise<void>;
  accept(requestId: string, addresseeId: string): Promise<Friendship>;
  areFriends(a: string, b: string): Promise<boolean>;
  /** Ids of a user's accepted friends. */
  friendIds(userId: string): Promise<string[]>;
  incomingRequests(userId: string): Promise<IncomingRequest[]>;
}

export interface PlaceRepository {
  create(place: Place): Promise<void>;
  listByUser(userId: string): Promise<Place[]>;
  findById(id: string): Promise<Place | null>;
  delete(id: string, userId: string): Promise<void>;
}

export interface LocationHistoryRepository {
  /** Append-only; deduped on uuid. */
  insertBatch(fixes: LocationFix[]): Promise<void>;
}

export interface NearbyUser {
  readonly userId: string;
  readonly distanceMetres: number;
}

/**
 * Current presence per user — the hot state friends watch, and the "who's
 * nearby" index. The Postgres adapter keeps it in a row + column; the Redis
 * adapter uses a hash + GEO, taking the per-update churn off the primary.
 */
export interface PresenceStore {
  record(presence: Presence): Promise<void>;
  get(userId: string): Promise<Presence | null>;
  getMany(userIds: string[]): Promise<Presence[]>;
  /** Friends of `userId` within the radius, nearest first (GEO / PostGIS KNN). */
  nearby(userId: string, candidateIds: string[], radiusMetres: number): Promise<NearbyUser[]>;
}

/**
 * Realtime fan-out. Presence goes to the user's own room, which their friends'
 * sockets have joined; place events the same. The gateway owns room membership,
 * derived from the friend graph, so the broadcaster just names the subject.
 */
export interface PresenceBroadcaster {
  publishPresence(update: PresenceUpdate): void;
  publishPlaceEvent(event: PlaceEvent): void;
  /** Notify a specific user (their inbox room) of an incoming friend request. */
  notifyRequest(addresseeId: string, payload: Record<string, unknown>): void;
}

export interface TokenService {
  issue(userId: string): string;
  verify(token: string): string; // returns userId
}
