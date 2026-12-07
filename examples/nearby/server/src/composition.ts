import type { Pool } from 'pg';
import type { Server } from 'socket.io';
import { IngestLocationBatch } from './application/use-cases/ingest-location-batch';
import { Authenticate } from './application/use-cases/authenticate';
import {
  AcceptFriendRequest,
  ListFriends,
  ListIncomingRequests,
  SendFriendRequest,
} from './application/use-cases/friendships';
import { CreatePlace, DeletePlace, ListPlaces } from './application/use-cases/places';
import { FindNearbyFriends } from './application/use-cases/find-nearby-friends';
import { SetSharingMode } from './application/use-cases/sharing';
import {
  InlineIngestPipeline,
  type BatchHandler,
  type IngestPipeline,
} from './application/ingest-pipeline';
import type { PresenceStore } from './domain/ports';
import type { AppConfig } from './infrastructure/config';
import type { Logger } from './infrastructure/logger';
import { systemClock, uuidGenerator } from './infrastructure/system';
import { JwtTokenService } from './infrastructure/auth/jwt-token-service';
import { PgFriendshipRepository } from './infrastructure/repositories/pg-friendship-repository';
import { PgLocationHistoryRepository } from './infrastructure/repositories/pg-location-history-repository';
import { PgPlaceRepository } from './infrastructure/repositories/pg-place-repository';
import { PgPresenceStore } from './infrastructure/repositories/pg-presence-store';
import { PgUserRepository } from './infrastructure/repositories/pg-user-repository';
import type { RedisClients } from './infrastructure/redis/clients';
import { RedisPresenceStore } from './infrastructure/redis/redis-presence-store';
import { RedisStreamIngestPipeline } from './infrastructure/redis/redis-stream-ingest-pipeline';
import { NearbyGateway } from './infrastructure/realtime/nearby-gateway';
import { createApp, type HttpDeps } from './interfaces/http/app';
import type { Express } from 'express';

export interface Container {
  readonly app: Express;
  readonly pipeline: IngestPipeline;
  readonly gateway: NearbyGateway;
}

export interface ContainerDeps {
  readonly config: AppConfig;
  readonly pool: Pool;
  readonly io: Server;
  readonly logger: Logger;
  readonly redis?: RedisClients;
}

/**
 * The one place adapters are chosen and wired. With Redis present the hot paths
 * run on the scale-out adapters (presence hash + GEO, Redis Streams ingest, and
 * — set up in main — the Socket.IO Redis adapter); without it the single-node
 * Postgres path is used. The use cases are identical either way.
 */
export function buildContainer(deps: ContainerDeps): Container {
  const { config, pool, io, logger, redis } = deps;

  const tokens = new JwtTokenService(config.JWT_SECRET);
  const users = new PgUserRepository(pool);
  const friendships = new PgFriendshipRepository(pool);
  const places = new PgPlaceRepository(pool);
  const history = new PgLocationHistoryRepository(pool);

  const presence: PresenceStore = redis
    ? new RedisPresenceStore(redis.general)
    : new PgPresenceStore(pool);

  const gateway = new NearbyGateway(
    io,
    tokens,
    friendships,
    users,
    presence,
    config.PRESENCE_BROADCAST_THROTTLE_MS,
    logger,
  );
  gateway.register();

  const ingest = new IngestLocationBatch(users, history, presence, places, gateway);
  const handler: BatchHandler = (userId, fixes) =>
    ingest.execute(userId, fixes).then(() => undefined);

  const pipeline: IngestPipeline = redis
    ? new RedisStreamIngestPipeline(redis.general, redis.streamBlocking, handler, logger)
    : new InlineIngestPipeline(handler);

  const httpDeps: HttpDeps = {
    config,
    logger,
    tokens,
    pipeline,
    users,
    authenticateUser: new Authenticate(users, tokens, uuidGenerator),
    sendFriendRequest: new SendFriendRequest(
      users,
      friendships,
      gateway,
      uuidGenerator,
      systemClock,
    ),
    acceptFriendRequest: new AcceptFriendRequest(friendships),
    listIncomingRequests: new ListIncomingRequests(friendships),
    listFriends: new ListFriends(users, friendships, presence),
    findNearbyFriends: new FindNearbyFriends(friendships, presence),
    setSharingMode: new SetSharingMode(users, presence, gateway, systemClock),
    createPlace: new CreatePlace(places, uuidGenerator),
    listPlaces: new ListPlaces(places),
    deletePlace: new DeletePlace(places),
  };

  return { app: createApp(httpDeps), pipeline, gateway };
}
