import type { Pool } from 'pg';
import type { Friendship, IncomingRequest } from '../../domain/entities';
import { ConflictError } from '../../domain/errors';
import type { FriendshipRepository } from '../../domain/ports';

interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted';
  created_at: Date;
}

const toFriendship = (r: FriendshipRow): Friendship => ({
  id: r.id,
  requesterId: r.requester_id,
  addresseeId: r.addressee_id,
  status: r.status,
  createdAt: r.created_at,
});

export class PgFriendshipRepository implements FriendshipRepository {
  constructor(private readonly pool: Pool) {}

  async request(friendship: Friendship): Promise<void> {
    await this.pool.query(
      `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at)
       VALUES ($1, $2, $3, 'pending', $4)`,
      [friendship.id, friendship.requesterId, friendship.addresseeId, friendship.createdAt],
    );
  }

  async accept(requestId: string, addresseeId: string): Promise<Friendship> {
    // Only the addressee of a still-pending request may accept it.
    const { rows } = await this.pool.query<FriendshipRow>(
      `UPDATE friendships SET status = 'accepted'
        WHERE id = $1 AND addressee_id = $2 AND status = 'pending'
        RETURNING id, requester_id, addressee_id, status, created_at`,
      [requestId, addresseeId],
    );
    if (!rows[0]) throw new ConflictError('no pending request to accept');
    return toFriendship(rows[0]);
  }

  async areFriends(a: string, b: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT 1 FROM friendships
        WHERE status = 'accepted'
          AND ((requester_id = $1 AND addressee_id = $2)
            OR (requester_id = $2 AND addressee_id = $1))
        LIMIT 1`,
      [a, b],
    );
    return rows.length > 0;
  }

  async friendIds(userId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ friend_id: string }>(
      `SELECT CASE WHEN requester_id = $1 THEN addressee_id ELSE requester_id END AS friend_id
         FROM friendships
        WHERE status = 'accepted' AND (requester_id = $1 OR addressee_id = $1)`,
      [userId],
    );
    return rows.map((r) => r.friend_id);
  }

  async incomingRequests(userId: string): Promise<IncomingRequest[]> {
    const { rows } = await this.pool.query<{
      id: string;
      created_at: Date;
      uid: string;
      handle: string;
      name: string;
      color: string;
      sharing: 'live' | 'ghost';
    }>(
      `SELECT f.id, f.created_at,
              u.id AS uid, u.handle, u.name, u.color, u.sharing
         FROM friendships f
         JOIN users u ON u.id = f.requester_id
        WHERE f.addressee_id = $1 AND f.status = 'pending'
        ORDER BY f.created_at DESC`,
      [userId],
    );
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      from: { id: r.uid, handle: r.handle, name: r.name, color: r.color, sharing: r.sharing },
    }));
  }
}
