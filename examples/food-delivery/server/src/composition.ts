import type { Express } from 'express';
import type { Pool } from 'pg';
import type { Server } from 'socket.io';
import { EtaEstimator } from './application/eta';
import { AssignDriver } from './application/use-cases/assign-driver';
import { AuthenticateCustomer, AuthenticateDriver } from './application/use-cases/authenticate';
import { CreateOrder } from './application/use-cases/create-order';
import { FindNearbyDrivers } from './application/use-cases/find-nearby-drivers';
import { GetOrderTracking } from './application/use-cases/get-order-tracking';
import { IngestLocationBatch } from './application/use-cases/ingest-location-batch';
import { UpdateOrderStatus } from './application/use-cases/update-order-status';
import type { TokenPayload } from './domain/ports';
import type { AppConfig } from './infrastructure/config';
import { JwtTokenService } from './infrastructure/auth/jwt-token-service';
import type { Logger } from './infrastructure/logger';
import { TrackGateway } from './infrastructure/realtime/track-gateway';
import { PgCustomerRepository } from './infrastructure/repositories/pg-customer-repository';
import { PgDriverRepository } from './infrastructure/repositories/pg-driver-repository';
import { PgLocationRepository } from './infrastructure/repositories/pg-location-repository';
import { PgOrderRepository } from './infrastructure/repositories/pg-order-repository';
import { systemClock, uuidGenerator } from './infrastructure/system';
import { buildApp } from './interfaces/http/app';

export interface Container {
  readonly app: Express;
  readonly gateway: TrackGateway;
}

/**
 * The composition root: the one place that knows every concrete class and wires
 * the object graph. Everything else depends only on ports, so this is also the
 * only file to touch when swapping an adapter (Postgres → Redis, Socket.IO → …).
 *
 * `io` is created and its lifecycle owned by the caller (`main`) so the HTTP
 * server and the realtime server share one process and one shutdown path.
 */
export function buildContainer(args: {
  config: AppConfig;
  pool: Pool;
  io: Server;
  logger: Logger;
}): Container {
  const { config, pool, io, logger } = args;

  const drivers = new PgDriverRepository(pool);
  const customers = new PgCustomerRepository(pool);
  const orders = new PgOrderRepository(pool);
  const locations = new PgLocationRepository(pool);

  const tokens = new JwtTokenService(config.JWT_SECRET);
  const eta = new EtaEstimator(config.ETA_AVERAGE_SPEED_MPS);

  // A customer may watch their own order; the assigned driver may watch theirs.
  const canSubscribe = async (user: TokenPayload, orderId: string): Promise<boolean> => {
    const order = await orders.findById(orderId);
    return order !== null && (order.customerId === user.sub || order.driverId === user.sub);
  };

  const gateway = new TrackGateway(
    io,
    tokens,
    canSubscribe,
    config.TRACKING_BROADCAST_THROTTLE_MS,
    logger,
  );

  const app = buildApp({
    pool,
    tokens,
    logger,
    authDriver: new AuthenticateDriver(drivers, tokens, uuidGenerator),
    authCustomer: new AuthenticateCustomer(customers, tokens, uuidGenerator),
    createOrder: new CreateOrder(orders, customers, uuidGenerator, systemClock),
    assignDriver: new AssignDriver(orders, drivers, systemClock),
    updateStatus: new UpdateOrderStatus(orders, drivers, systemClock),
    getTracking: new GetOrderTracking(orders, locations, eta),
    findNearby: new FindNearbyDrivers(drivers),
    ingest: new IngestLocationBatch(orders, locations, gateway, eta),
  });

  return { app, gateway };
}
