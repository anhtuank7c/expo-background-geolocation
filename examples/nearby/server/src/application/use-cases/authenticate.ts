import type { User } from '../../domain/entities';
import { ConflictError } from '../../domain/errors';
import type { IdGenerator, TokenService, UserRepository } from '../../domain/ports';

const PALETTE = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6'];

export interface AuthResult {
  readonly token: string;
  readonly user: User;
}

/**
 * Demo authentication. A real app verifies against an identity provider; here
 * signing in with a handle provisions the account if new and returns a JWT. The
 * token is what the app feeds to `BackgroundGeolocation.ready({ authorization })`,
 * so the location uploads are authenticated the same way as everything else.
 */
export class Authenticate {
  constructor(
    private readonly users: UserRepository,
    private readonly tokens: TokenService,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: { handle: string; name: string }): Promise<AuthResult> {
    const handle = input.handle.trim().toLowerCase();
    const existing = await this.users.findByHandle(handle);
    if (existing) {
      return { token: this.tokens.issue(existing.id), user: existing };
    }

    const id = this.ids.next();
    const color = PALETTE[hash(id) % PALETTE.length] ?? PALETTE[0]!;
    const user: User = { id, handle, name: input.name.trim(), color, sharing: 'live' };
    try {
      await this.users.create(user);
    } catch {
      throw new ConflictError(`handle @${handle} is taken`);
    }
    return { token: this.tokens.issue(user.id), user };
  }
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
