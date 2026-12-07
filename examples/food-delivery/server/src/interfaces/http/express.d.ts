import type { TokenPayload } from '../../domain/ports';

// Attach the authenticated principal to the request (set by the auth middleware).
declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

export {};
