import type { Server, Socket } from 'socket.io';
import type { PlaceEvent, PresenceUpdate } from '../../domain/entities';
import type {
  FriendshipRepository,
  PresenceBroadcaster,
  PresenceStore,
  TokenService,
  UserRepository,
} from '../../domain/ports';
import type { Logger } from '../logger';
import { toPlaceWire, toPresenceWire } from './serialize';

const userRoom = (userId: string): string => `user:${userId}`;
const inboxRoom = (userId: string): string => `inbox:${userId}`;

/**
 * The realtime fan-out. Every user has a room named after them; a friend's
 * socket joins that room, so publishing a user's presence to their own room
 * reaches exactly their friends. Room membership is derived server-side from the
 * accepted-friend graph — a client cannot subscribe to someone who hasn't
 * accepted them, which is the privacy guarantee.
 *
 * Presence is coalesced per user (leading + trailing edge) so a fast-moving
 * friend emits at most once per throttle window. With the Socket.IO Redis
 * adapter attached (see main.ts), `io.to(room).emit` fans out across every
 * server instance, so a friend connected to another node still receives it.
 */
export class NearbyGateway implements PresenceBroadcaster {
  private readonly latest = new Map<string, PresenceUpdate>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly io: Server,
    private readonly tokens: TokenService,
    private readonly friendships: FriendshipRepository,
    private readonly users: UserRepository,
    private readonly presence: PresenceStore,
    private readonly throttleMs: number,
    private readonly logger: Logger,
  ) {}

  register(): void {
    this.io.use((socket, next) => {
      const token = (socket.handshake.auth as { token?: string } | undefined)?.token;
      try {
        if (!token) throw new Error('missing token');
        socket.data.userId = this.tokens.verify(token);
        next();
      } catch {
        next(new Error('unauthorized'));
      }
    });

    this.io.on('connection', (socket) => {
      const userId = socket.data.userId as string;
      socket.join(inboxRoom(userId));
      void this.joinFriendRooms(socket, userId);
      // After sending/accepting a request, the client asks to recompute its rooms.
      socket.on('resync', () => {
        void this.joinFriendRooms(socket, userId);
      });
    });
  }

  private async joinFriendRooms(socket: Socket, userId: string): Promise<void> {
    try {
      const ids = await this.friendships.friendIds(userId);
      for (const room of socket.rooms) {
        if (room.startsWith('user:')) socket.leave(room);
      }
      for (const id of ids) socket.join(userRoom(id));

      const [friends, presences] = await Promise.all([
        this.users.findManyByIds(ids),
        this.presence.getMany(ids),
      ]);
      const byId = new Map(friends.map((f) => [f.id, f]));
      for (const p of presences) {
        const u = byId.get(p.userId);
        if (u)
          socket.emit('presence:update', toPresenceWire({ ...p, name: u.name, color: u.color }));
      }
    } catch (err) {
      this.logger.error({ err, userId }, 'failed to join friend rooms');
    }
  }

  publishPresence(update: PresenceUpdate): void {
    this.latest.set(update.userId, update);
    if (this.timers.has(update.userId)) return; // in cooldown; trailing edge will send
    this.emitNow(update.userId);
    this.arm(update.userId);
  }

  publishPlaceEvent(event: PlaceEvent): void {
    this.io.to(userRoom(event.userId)).emit('place:event', toPlaceWire(event));
  }

  notifyRequest(addresseeId: string, payload: Record<string, unknown>): void {
    this.io.to(inboxRoom(addresseeId)).emit('friend:request', payload);
  }

  /** Clear pending timers (graceful shutdown). */
  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.latest.clear();
  }

  private emitNow(userId: string): void {
    const update = this.latest.get(userId);
    if (!update) return;
    this.latest.delete(userId);
    this.io.to(userRoom(userId)).emit('presence:update', toPresenceWire(update));
  }

  private arm(userId: string): void {
    this.timers.set(
      userId,
      setTimeout(() => {
        this.timers.delete(userId);
        if (this.latest.has(userId)) {
          this.emitNow(userId);
          this.arm(userId); // keep the window open while updates keep arriving
        }
      }, this.throttleMs),
    );
  }
}
