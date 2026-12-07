import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AuthError, ForbiddenError } from '../../../domain/errors';
import type { TokenPayload, TokenService } from '../../../domain/ports';

/**
 * Bearer-token authentication. The driver app's background-geolocation uploads
 * send `Authorization: Bearer <jwt>`, so the same middleware guards the tracking
 * ingest route and the REST routes.
 */
export function authenticate(tokens: TokenService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AuthError('missing bearer token');
    }
    req.user = tokens.verify(header.slice('Bearer '.length).trim());
    next();
  };
}

export function requireRole(role: TokenPayload['role']): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.user?.role !== role) {
      throw new ForbiddenError(`requires ${role} role`);
    }
    next();
  };
}
