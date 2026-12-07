import { Router } from 'express';
import type { FindNearbyDrivers } from '../../../application/use-cases/find-nearby-drivers';
import { latLng } from '../../../domain/coordinates';
import { asyncHandler } from '../middleware/async-handler';
import { nearbyQuerySchema } from '../dto';

/** Dispatch helper: nearest available drivers to a point (PostGIS KNN). */
export function driverRoutes(findNearby: FindNearbyDrivers): Router {
  const router = Router();

  router.get(
    '/nearby',
    asyncHandler(async (req, res) => {
      const { lat, lng, radius, limit } = nearbyQuerySchema.parse(req.query);
      const drivers = await findNearby.execute(latLng(lat, lng), radius, limit);
      res.json({ drivers });
    }),
  );

  return router;
}
