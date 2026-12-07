import { Router } from 'express';
import type { AssignDriver } from '../../../application/use-cases/assign-driver';
import type { CreateOrder } from '../../../application/use-cases/create-order';
import type { GetOrderTracking } from '../../../application/use-cases/get-order-tracking';
import type { UpdateOrderStatus } from '../../../application/use-cases/update-order-status';
import { latLng } from '../../../domain/coordinates';
import { AuthError } from '../../../domain/errors';
import { asyncHandler } from '../middleware/async-handler';
import { requireRole } from '../middleware/authenticate';
import { pathParam } from '../params';
import { assignDriverSchema, createOrderSchema, updateStatusSchema } from '../dto';

export interface OrderUseCases {
  readonly createOrder: CreateOrder;
  readonly assignDriver: AssignDriver;
  readonly updateStatus: UpdateOrderStatus;
  readonly getTracking: GetOrderTracking;
}

/** Order lifecycle + the tracking read model. All routes require authentication. */
export function orderRoutes(uc: OrderUseCases): Router {
  const router = Router();

  // A customer creates their own order.
  router.post(
    '/',
    requireRole('customer'),
    asyncHandler(async (req, res) => {
      const customerId = req.user?.sub;
      if (!customerId) throw new AuthError('no principal');
      const body = createOrderSchema.parse(req.body);
      const order = await uc.createOrder.execute({
        customerId,
        restaurant: latLng(body.restaurant.latitude, body.restaurant.longitude),
        dropoff: latLng(body.dropoff.latitude, body.dropoff.longitude),
      });
      res.status(201).json(order);
    }),
  );

  // Dispatch assigns a driver (open to any authenticated caller in this demo).
  router.post(
    '/:id/assign',
    asyncHandler(async (req, res) => {
      const { driverId } = assignDriverSchema.parse(req.body);
      const order = await uc.assignDriver.execute(pathParam(req, 'id'), driverId);
      res.json(order);
    }),
  );

  // Advance the order through its lifecycle.
  router.patch(
    '/:id/status',
    asyncHandler(async (req, res) => {
      const { status } = updateStatusSchema.parse(req.body);
      const order = await uc.updateStatus.execute(pathParam(req, 'id'), status);
      res.json(order);
    }),
  );

  // Initial load / reconnect fetch for the tracking screen.
  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const tracking = await uc.getTracking.execute(pathParam(req, 'id'));
      res.json(tracking);
    }),
  );

  return router;
}
