import { Router } from 'express';
import type { AuthenticateCustomer, AuthenticateDriver } from '../../../application/use-cases/authenticate';
import { asyncHandler } from '../middleware/async-handler';
import { authCustomerSchema, authDriverSchema } from '../dto';

/** Public demo login. Returns a JWT; the driver's token is what the app feeds to the library. */
export function authRoutes(
  authDriver: AuthenticateDriver,
  authCustomer: AuthenticateCustomer,
): Router {
  const router = Router();

  router.post(
    '/driver',
    asyncHandler(async (req, res) => {
      const result = await authDriver.execute(authDriverSchema.parse(req.body));
      res.status(201).json(result);
    }),
  );

  router.post(
    '/customer',
    asyncHandler(async (req, res) => {
      const result = await authCustomer.execute(authCustomerSchema.parse(req.body));
      res.status(201).json(result);
    }),
  );

  return router;
}
