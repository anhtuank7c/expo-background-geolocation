import type { Pool } from 'pg';
import type { SharingMode, User } from '../../domain/entities';
import type { UserRepository } from '../../domain/ports';

interface UserRow {
  id: string;
  handle: string;
  name: string;
  color: string;
  sharing: SharingMode;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  handle: r.handle,
  name: r.name,
  color: r.color,
  sharing: r.sharing,
});

const COLUMNS = 'id, handle, name, color, sharing';

export class PgUserRepository implements UserRepository {
  constructor(private readonly pool: Pool) {}

  async findById(id: string): Promise<User | null> {
    const { rows } = await this.pool.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE id = $1`, [
      id,
    ]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findByHandle(handle: string): Promise<User | null> {
    const { rows } = await this.pool.query<UserRow>(
      `SELECT ${COLUMNS} FROM users WHERE handle = $1`,
      [handle],
    );
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findManyByIds(ids: string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    const { rows } = await this.pool.query<UserRow>(
      `SELECT ${COLUMNS} FROM users WHERE id = ANY($1)`,
      [ids],
    );
    return rows.map(toUser);
  }

  async create(user: User): Promise<void> {
    await this.pool.query(
      `INSERT INTO users (id, handle, name, color, sharing) VALUES ($1, $2, $3, $4, $5)`,
      [user.id, user.handle, user.name, user.color, user.sharing],
    );
  }

  async setSharing(id: string, mode: SharingMode): Promise<void> {
    await this.pool.query('UPDATE users SET sharing = $2 WHERE id = $1', [id, mode]);
  }
}
