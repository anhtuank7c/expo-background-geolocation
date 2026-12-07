import { Router } from 'express';
import type { HttpDeps } from '../app';
import { asyncHandler } from '../middleware/async-handler';
import { friendRequestSchema } from '../dto';
import { pathParam, requireUserId } from '../params';

export function friendRoutes(deps: HttpDeps): Router {
  const router = Router();

  // Friends with their current presence — the map's initial data.
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const friends = await deps.listFriends.execute(requireUserId(req));
      res.json({ friends });
    }),
  );

  // Friends near me right now (GEO / PostGIS KNN among the friend graph).
  router.get(
    '/nearby',
    asyncHandler(async (req, res) => {
      const radius = Number(req.query.radius) || deps.config.NEARBY_RADIUS_METRES;
      const nearby = await deps.findNearbyFriends.execute(requireUserId(req), radius);
      res.json({ nearby, radiusMetres: radius });
    }),
  );

  router.get(
    '/requests',
    asyncHandler(async (req, res) => {
      const requests = await deps.listIncomingRequests.execute(requireUserId(req));
      res.json({ requests });
    }),
  );

  router.post(
    '/requests',
    asyncHandler(async (req, res) => {
      const { handle } = friendRequestSchema.parse(req.body);
      await deps.sendFriendRequest.execute(requireUserId(req), handle);
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    '/requests/:id/accept',
    asyncHandler(async (req, res) => {
      const friendship = await deps.acceptFriendRequest.execute(
        pathParam(req, 'id'),
        requireUserId(req),
      );
      res.json({ friendship });
    }),
  );

  return router;
}
