import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AuthError } from '../../../domain/errors';
import type { TokenService } from '../../../domain/ports';

/**
 * Bearer-token authentication. The app's background-geolocation uploads send
 * `Authorization: Bearer <jwt>`, so the same middleware guards the location
 * ingest route and the REST routes. The authenticated user id is attached to the
 * request.
 */
export function authenticate(tokens: TokenService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AuthError('missing bearer token');
    }
    req.userId = tokens.verify(header.slice('Bearer '.length).trim());
    next();
  };
}
