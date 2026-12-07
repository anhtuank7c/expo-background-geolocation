import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Wrap an async handler so a rejected promise reaches Express's error pipeline
 * instead of crashing the process (Express 4 does not await handlers).
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
