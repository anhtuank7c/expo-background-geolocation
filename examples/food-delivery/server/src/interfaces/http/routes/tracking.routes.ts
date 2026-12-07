import { Router } from 'express';
import type { IngestPipeline } from '../../../application/ingest-pipeline';
import { AuthError } from '../../../domain/errors';
import { asyncHandler } from '../middleware/async-handler';
import { requireRole } from '../middleware/authenticate';
import { toLocationFix, trackingBatchSchema } from '../dto';

/**
 * The expo-background-geolocation upload endpoint. Configure the driver app with
 * `url: <server>/api/v1/tracking/batch` and `authorization.accessToken: <jwt>`;
 * the library then POSTs batches here with a Bearer token. The driver is taken
 * from the token, never the body, so a client cannot post as another driver.
 *
 * The batch is handed to the ingest pipeline — processed inline on a single node,
 * or enqueued onto a Redis stream for a worker to drain when scaled out.
 */
export function trackingRoutes(pipeline: IngestPipeline): Router {
  const router = Router();

  router.post(
    '/batch',
    requireRole('driver'),
    asyncHandler(async (req, res) => {
      const driverId = req.user?.sub;
      if (!driverId) throw new AuthError('no principal');

      const locations = trackingBatchSchema.parse(req.body);
      const fixes = locations.map((loc) => toLocationFix(driverId, loc));
      const result = await pipeline.submit(driverId, fixes);

      // 200 with a small ack; the library treats 2xx as success and clears the batch.
      res.status(200).json(result);
    }),
  );

  return router;
}
