import { Router } from 'express';
import type { HttpDeps } from '../app';
import { asyncHandler } from '../middleware/async-handler';
import { toLocationFix, trackingBatchSchema } from '../dto';
import { requireUserId } from '../params';

/**
 * The library's upload endpoint. expo-background-geolocation POSTs
 * `{ "location": [ ... ] }` here with a bearer token. We parse it to domain
 * fixes and hand it to the ingest pipeline, which fast-acks (Redis Streams in
 * scale-out mode, inline otherwise) and processes asynchronously.
 *
 * A 200 with no error tells the library the batch is safely received, so it may
 * drop those records from its on-device queue.
 */
export function trackingRoutes(deps: HttpDeps): Router {
  const router = Router();

  router.post(
    '/batch',
    asyncHandler(async (req, res) => {
      const userId = requireUserId(req);
      const locations = trackingBatchSchema.parse(req.body);
      const fixes = locations.map((loc) => toLocationFix(userId, loc));
      const result = await deps.pipeline.submit(userId, fixes);
      res.json({ accepted: result.accepted, queued: result.queued });
    }),
  );

  return router;
}
