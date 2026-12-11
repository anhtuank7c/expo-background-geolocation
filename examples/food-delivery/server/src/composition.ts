import type { Express } from 'express';
import type { Pool } from 'pg';
import type { Server } from 'socket.io';
import { EtaEstimator } from './application/eta';
import {
  InlineIngestPipeline,
  type BatchHandler,
  type IngestPipeline,
} from './application/ingest-pipeline';
import { AssignDriver } from './application/use-cases/assign-driver';
import { AuthenticateCustomer, AuthenticateDriver } from './application/use-cases/authenticate';
import { CreateOrder } from './application/use-cases/create-order';
import { FindNearbyDrivers } from './application/use-cases/find-nearby-drivers';
import { GetDriverActiveOrder } from './application/use-cases/get-driver-active-order';
import { GetOrderTracking } from './application/use-cases/get-order-tracking';
import { IngestLocationBatch } from './application/use-cases/ingest-location-batch';
import { ListAvailableOrders } from './application/use-cases/list-available-orders';
import { UpdateOrderStatus } from './application/use-cases/update-order-status';
import type { CurrentLocationStore, SnapshotCache, TokenPayload } from './domain/ports';
import type { AppConfig } from './infrastructure/config';
import { JwtTokenService } from './infrastructure/auth/jwt-token-service';
import type { Logger } from './infrastructure/logger';
import { InMemorySnapshotCache } from './infrastructure/realtime/in-memory-snapshot-cache';
import { TrackGateway } from './infrastructure/realtime/track-gateway';
import type { RedisClients } from './infrastructure/redis/clients';
import { RedisCurrentLocationStore } from './infrastructure/redis/redis-current-location-store';
import { RedisSnapshotCache } from './infrastructure/redis/redis-snapshot-cache';
import { RedisStreamIngestPipeline } from './infrastructure/redis/redis-stream-ingest-pipeline';
import { PgCurrentLocationStore } from './infrastructure/repositories/pg-current-location-store';
import { PgCustomerRepository } from './infrastructure/repositories/pg-customer-repository';
import { PgDriverRepository } from './infrastructure/repositories/pg-driver-repository';
import { PgLocationRepository } from './infrastructure/repositories/pg-location-repository';
import { PgOrderRepository } from './infrastructure/repositories/pg-order-repository';
import { systemClock, uuidGenerator } from './infrastructure/system';
import { buildApp } from './interfaces/http/app';

export interface Container {
  readonly app: Express;
  readonly pipeline: IngestPipeline;
}

/**
 * The composition root: the one place that knows every concrete class and wires
 * the object graph. Everything else depends only on ports, so this is the only
 * file that changes when selecting adapters.
 *
 * When `redis` is present the scale-out adapters are chosen — Redis GEO for live
 * positions, a shared snapshot cache, and a Redis Streams ingest pipeline;
 * otherwise the single-node Postgres/in-memory defaults are used. (The Socket.IO
 * Redis adapter itself is attached in `main`, which owns `io`.)
 */
export function buildContainer(args: {
  config: AppConfig;
  pool: Pool;
  io: Server;
  logger: Logger;
  redis?: RedisClients;
}): Container {
  const { config, pool, io, logger, redis } = args;

  const drivers = new PgDriverRepository(pool);
  const customers = new PgCustomerRepository(pool);
  const orders = new PgOrderRepository(pool);
  const locations = new PgLocationRepository(pool);

  const tokens = new JwtTokenService(config.JWT_SECRET);
  const eta = new EtaEstimator(config.ETA_AVERAGE_SPEED_MPS);

  const currentLocation: CurrentLocationStore = redis
    ? new RedisCurrentLocationStore(redis.general)
    : new PgCurrentLocationStore(pool);
  const snapshotCache: SnapshotCache = redis
    ? new RedisSnapshotCache(redis.general)
    : new InMemorySnapshotCache();

  // A customer may watch their own order; the assigned driver may watch theirs.
  const canSubscribe = async (user: TokenPayload, orderId: string): Promise<boolean> => {
    const order = await orders.findById(orderId);
    return order !== null && (order.customerId === user.sub || order.driverId === user.sub);
  };

  const gateway = new TrackGateway(
    io,
    tokens,
    canSubscribe,
    snapshotCache,
    config.TRACKING_BROADCAST_THROTTLE_MS,
    logger,
  );

  const ingest = new IngestLocationBatch(orders, locations, currentLocation, gateway, eta);
  const handler: BatchHandler = async (driverId, fixes) => {
    await ingest.execute(driverId, fixes);
  };
  const pipeline: IngestPipeline = redis
    ? new RedisStreamIngestPipeline(redis.general, redis.streamBlocking, handler, logger)
    : new InlineIngestPipeline(handler);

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
    listAvailable: new ListAvailableOrders(orders),
    getDriverActiveOrder: new GetDriverActiveOrder(orders),
    findNearby: new FindNearbyDrivers(currentLocation, drivers),
    ingestPipeline: pipeline,
  });

  return { app, pipeline };
}
