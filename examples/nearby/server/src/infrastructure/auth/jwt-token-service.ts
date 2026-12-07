import jwt from 'jsonwebtoken';
import { AuthError } from '../../domain/errors';
import type { TokenService } from '../../domain/ports';

/**
 * HS256 JWTs carrying the user id as the subject. The token is handed to the app
 * and set as `authorization.accessToken` on expo-background-geolocation, so the
 * location uploads are authenticated by the same {@link verify} as the REST and
 * socket layers.
 */
export class JwtTokenService implements TokenService {
  constructor(
    private readonly secret: string,
    private readonly ttlSeconds = 60 * 60 * 24 * 30,
  ) {}

  issue(userId: string): string {
    return jwt.sign({}, this.secret, { subject: userId, expiresIn: this.ttlSeconds });
  }

  verify(token: string): string {
    try {
      const decoded = jwt.verify(token, this.secret);
      if (typeof decoded !== 'object' || decoded === null || typeof decoded.sub !== 'string') {
        throw new AuthError('malformed token');
      }
      return decoded.sub;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError('invalid or expired token');
    }
  }
}
