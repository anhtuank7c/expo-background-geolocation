import cors from 'cors';
import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import type { Pool } from 'pg';
import type { AssignDriver } from '../../application/use-cases/assign-driver';
import type {
  AuthenticateCustomer,
  AuthenticateDriver,
} from '../../application/use-cases/authenticate';
import type { CreateOrder } from '../../application/use-cases/create-order';
import type { FindNearbyDrivers } from '../../application/use-cases/find-nearby-drivers';
import type { GetDriverActiveOrder } from '../../application/use-cases/get-driver-active-order';
import type { GetOrderTracking } from '../../application/use-cases/get-order-tracking';
import type { IngestPipeline } from '../../application/ingest-pipeline';
import type { ListAvailableOrders } from '../../application/use-cases/list-available-orders';
import type { UpdateOrderStatus } from '../../application/use-cases/update-order-status';
import type { TokenService } from '../../domain/ports';
import type { Logger } from '../../infrastructure/logger';
import { authenticate } from './middleware/authenticate';
import { errorHandler } from './middleware/error-handler';
import { authRoutes } from './routes/auth.routes';
import { driverRoutes } from './routes/drivers.routes';
import { healthRoutes } from './routes/health.routes';
import { orderRoutes } from './routes/orders.routes';
import { trackingRoutes } from './routes/tracking.routes';

export interface HttpDeps {
  readonly pool: Pool;
  readonly tokens: TokenService;
  readonly logger: Logger;
  readonly authDriver: AuthenticateDriver;
  readonly authCustomer: AuthenticateCustomer;
  readonly createOrder: CreateOrder;
  readonly assignDriver: AssignDriver;
  readonly updateStatus: UpdateOrderStatus;
  readonly getTracking: GetOrderTracking;
  readonly listAvailable: ListAvailableOrders;
  readonly getDriverActiveOrder: GetDriverActiveOrder;
  readonly findNearby: FindNearbyDrivers;
  readonly ingestPipeline: IngestPipeline;
}

export function buildApp(deps: HttpDeps): Express {
  const app = express();

  app.use(cors());
  // Batches can be sizeable when a backlog flushes after reconnecting.
  app.use(express.json({ limit: '5mb' }));
  app.use(pinoHttp({ logger: deps.logger }));

  app.use('/health', healthRoutes(deps.pool));
  app.use('/api/v1/auth', authRoutes(deps.authDriver, deps.authCustomer));

  // Everything below requires a valid bearer token.
  const authed = express.Router();
  authed.use(authenticate(deps.tokens));
  authed.use('/orders', orderRoutes(deps));
  authed.use('/tracking', trackingRoutes(deps.ingestPipeline));
  authed.use('/drivers', driverRoutes(deps.findNearby));
  app.use('/api/v1', authed);

  app.use(errorHandler(deps.logger));
  return app;
}
