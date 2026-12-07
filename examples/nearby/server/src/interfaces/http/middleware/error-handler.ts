import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { DomainError } from '../../../domain/errors';
import type { Logger } from '../../../infrastructure/logger';

/**
 * Single place that turns thrown errors into HTTP responses: domain errors carry
 * their own status/code, Zod errors become 422, anything else is a logged 500
 * with no internals leaked to the client.
 */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  // Express identifies an error handler by its four-arg arity; `_next` must stay.
  return (err, _req, res, _next) => {
    if (err instanceof DomainError) {
      res.status(err.httpStatus).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof ZodError) {
      res.status(422).json({
        error: { code: 'validation_error', message: 'invalid request', details: err.issues },
      });
      return;
    }
    logger.error({ err }, 'unhandled error');
    res.status(500).json({ error: { code: 'internal_error', message: 'internal server error' } });
  };
}
