import { Router } from 'express';
import { NotFoundError } from '../../../domain/errors';
import type { HttpDeps } from '../app';
import { asyncHandler } from '../middleware/async-handler';
import { sharingSchema } from '../dto';
import { requireUserId } from '../params';

export function meRoutes(deps: HttpDeps): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = await deps.users.findById(requireUserId(req));
      if (!user) throw new NotFoundError('user', requireUserId(req));
      res.json({ user });
    }),
  );

  // Flip live <-> ghost. Takes effect immediately and is pushed to friends.
  router.patch(
    '/sharing',
    asyncHandler(async (req, res) => {
      const { mode } = sharingSchema.parse(req.body);
      await deps.setSharingMode.execute(requireUserId(req), mode);
      res.json({ sharing: mode });
    }),
  );

  return router;
}
