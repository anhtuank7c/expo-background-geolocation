import { Router } from 'express';
import type { HttpDeps } from '../app';
import { asyncHandler } from '../middleware/async-handler';
import { placeSchema } from '../dto';
import { pathParam, requireUserId } from '../params';

/**
 * Places (Home, Work, …). The app monitors each as a geofence with
 * `identifier = place.id`; crossings arrive in the location batch and become
 * friend-facing "arrived / left" events.
 */
export function placeRoutes(deps: HttpDeps): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const places = await deps.listPlaces.execute(requireUserId(req));
      res.json({ places });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const body = placeSchema.parse(req.body);
      const place = await deps.createPlace.execute({ userId: requireUserId(req), ...body });
      res.status(201).json({ place });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      await deps.deletePlace.execute(pathParam(req, 'id'), requireUserId(req));
      res.status(204).end();
    }),
  );

  return router;
}
