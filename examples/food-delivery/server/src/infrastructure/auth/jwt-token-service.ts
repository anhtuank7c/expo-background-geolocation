import jwt from 'jsonwebtoken';
import { AuthError } from '../../domain/errors';
import type { TokenPayload, TokenService } from '../../domain/ports';

/**
 * HS256 JWTs. The driver's token is handed verbatim to the mobile app and set as
 * `authorization.accessToken` on expo-background-geolocation, so the library's
 * batch uploads arrive with `Authorization: Bearer <token>` and are verified by
 * the same {@link verify} the REST routes use.
 */
export class JwtTokenService implements TokenService {
  constructor(
    private readonly secret: string,
    private readonly ttlSeconds = 60 * 60 * 24 * 7,
  ) {}

  issue(payload: TokenPayload): string {
    return jwt.sign({ role: payload.role }, this.secret, {
      subject: payload.sub,
      expiresIn: this.ttlSeconds,
    });
  }

  verify(token: string): TokenPayload {
    try {
      const decoded = jwt.verify(token, this.secret);
      if (
        typeof decoded !== 'object' ||
        decoded === null ||
        typeof decoded.sub !== 'string' ||
        (decoded.role !== 'driver' && decoded.role !== 'customer')
      ) {
        throw new AuthError('malformed token');
      }
      return { sub: decoded.sub, role: decoded.role };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError('invalid or expired token');
    }
  }
}
