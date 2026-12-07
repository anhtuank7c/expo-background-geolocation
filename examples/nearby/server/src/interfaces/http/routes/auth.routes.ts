import { Router } from 'express';
import type { HttpDeps } from '../app';
import { asyncHandler } from '../middleware/async-handler';
import { loginSchema } from '../dto';

/**
 * Demo login. POST a handle + name; a new handle is provisioned, an existing one
 * signs back in. Returns the user and a JWT. The app sets that JWT as
 * `authorization.accessToken`, so location uploads authenticate the same way.
 */
export function authRoutes(deps: HttpDeps): Router {
  const router = Router();

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const body = loginSchema.parse(req.body);
      const { token, user } = await deps.authenticateUser.execute(body);
      res.json({ token, user });
    }),
  );

  return router;
}
