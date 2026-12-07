import type { Server, Socket } from 'socket.io';
import type { TrackingSnapshot } from '../../domain/entities';
import type {
  SnapshotCache,
  TokenPayload,
  TokenService,
  TrackingBroadcaster,
} from '../../domain/ports';
import type { Logger } from '../logger';

/** Decides whether a given user may watch a given order (customer owns it, or is its driver). */
export type SubscriptionAuthorizer = (user: TokenPayload, orderId: string) => Promise<boolean>;

function roomFor(orderId: string): string {
  return `order:${orderId}`;
}

/** The wire shape: Dates become ISO strings so the payload is plain JSON. */
function serialize(s: TrackingSnapshot): Record<string, unknown> {
  return { ...s, recordedAt: s.recordedAt.toISOString() };
}

/**
 * Socket.IO fan-out of live tracking to customers, and the {@link TrackingBroadcaster}
 * the ingest use case publishes to. One room per order; a customer subscribes to
 * their order and receives `tracking:update` events.
 *
 * Driver fixes can arrive many times a second; broadcasting each one would waste
 * bandwidth and jank the map. Updates are therefore throttled per order —
 * leading edge emits immediately, then at most one emit per `throttleMs`,
 * coalescing to the most recent snapshot (the trailing edge). The latest
 * snapshot per order is written to a {@link SnapshotCache} and replayed to a
 * client the moment it subscribes (and on reconnect), so a late joiner is never
 * left with a blank map. With the Redis cache + Socket.IO Redis adapter, both the
 * replay and the fan-out work across every server instance.
 */
export class TrackGateway implements TrackingBroadcaster {
  private readonly pending = new Map<string, TrackingSnapshot>();
  private readonly cooldowns = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly io: Server,
    private readonly tokens: TokenService,
    private readonly canSubscribe: SubscriptionAuthorizer,
    private readonly cache: SnapshotCache,
    private readonly throttleMs: number,
    private readonly logger: Logger,
  ) {
    this.io.use((socket, next) => this.authenticate(socket, next));
    this.io.on('connection', (socket) => this.onConnection(socket));
  }

  publish(snapshot: TrackingSnapshot): void {
    void this.cache.set(snapshot).catch((err: unknown) => {
      this.logger.warn({ err }, 'snapshot cache write failed');
    });

    if (this.throttleMs <= 0) {
      this.emit(snapshot);
      return;
    }

    if (this.cooldowns.has(snapshot.orderId)) {
      this.pending.set(snapshot.orderId, snapshot); // coalesce; flushed at cooldown end
      return;
    }
    this.emit(snapshot); // leading edge
    this.startCooldown(snapshot.orderId);
  }

  private emit(snapshot: TrackingSnapshot): void {
    this.io.to(roomFor(snapshot.orderId)).emit('tracking:update', serialize(snapshot));
  }

  private startCooldown(orderId: string): void {
    const timer = setTimeout(() => {
      const trailing = this.pending.get(orderId);
      this.pending.delete(orderId);
      this.cooldowns.delete(orderId);
      if (trailing) {
        this.emit(trailing);
        this.startCooldown(orderId); // keep the window open while updates keep coming
      }
    }, this.throttleMs);
    timer.unref();
    this.cooldowns.set(orderId, timer);
  }

  private authenticate(socket: Socket, next: (err?: Error) => void): void {
    const raw = socket.handshake.auth?.token ?? socket.handshake.query?.token;
    const token = Array.isArray(raw) ? raw[0] : raw;
    if (typeof token !== 'string' || token.length === 0) {
      next(new Error('missing token'));
      return;
    }
    try {
      socket.data.user = this.tokens.verify(token);
      next();
    } catch {
      next(new Error('invalid token'));
    }
  }

  private onConnection(socket: Socket): void {
    const user = socket.data.user as TokenPayload;

    socket.on('subscribe', async (payload: { orderId?: unknown }, ack?: (res: unknown) => void) => {
      const orderId = typeof payload?.orderId === 'string' ? payload.orderId : null;
      if (!orderId) {
        ack?.({ ok: false, error: 'orderId required' });
        return;
      }
      if (!(await this.canSubscribe(user, orderId))) {
        ack?.({ ok: false, error: 'forbidden' });
        return;
      }
      await socket.join(roomFor(orderId));
      const snapshot = await this.cache.get(orderId);
      if (snapshot) socket.emit('tracking:update', serialize(snapshot));
      ack?.({ ok: true });
    });

    socket.on('unsubscribe', (payload: { orderId?: unknown }) => {
      if (typeof payload?.orderId === 'string') void socket.leave(roomFor(payload.orderId));
    });

    this.logger.debug({ sub: user.sub, role: user.role }, 'socket connected');
  }
}
