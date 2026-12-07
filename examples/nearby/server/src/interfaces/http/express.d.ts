// Attach the authenticated user id to the request (set by the auth middleware).
declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export {};
