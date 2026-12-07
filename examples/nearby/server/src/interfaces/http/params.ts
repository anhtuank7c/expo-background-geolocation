import type { Request } from 'express';
import { ValidationError } from '../../domain/errors';

/**
 * Read a required path parameter. With `noUncheckedIndexedAccess` the router's
 * params are typed as possibly-undefined; a matched route always has them, but
 * this makes that explicit instead of asserting.
 */
export function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new ValidationError(`missing path parameter: ${name}`);
  }
  return value;
}

/** The authenticated user id, set by the auth middleware on a guarded route. */
export function requireUserId(req: Request): string {
  if (!req.userId) throw new ValidationError('unauthenticated');
  return req.userId;
}
