import cors from 'cors';
import express, { type Express, Router } from 'express';
import type { AppConfig } from '../../infrastructure/config';
import type { Logger } from '../../infrastructure/logger';
import type { IngestPipeline } from '../../application/ingest-pipeline';
import type { Authenticate } from '../../application/use-cases/authenticate';
import type {
  AcceptFriendRequest,
  ListFriends,
  ListIncomingRequests,
  SendFriendRequest,
} from '../../application/use-cases/friendships';
import type { CreatePlace, DeletePlace, ListPlaces } from '../../application/use-cases/places';
import type { SetSharingMode } from '../../application/use-cases/sharing';
import type { FindNearbyFriends } from '../../application/use-cases/find-nearby-friends';
import type { UserRepository } from '../../domain/ports';
import type { TokenService } from '../../domain/ports';
import { authenticate } from './middleware/authenticate';
import { errorHandler } from './middleware/error-handler';
import { authRoutes } from './routes/auth.routes';
import { friendRoutes } from './routes/friends.routes';
import { meRoutes } from './routes/me.routes';
import { placeRoutes } from './routes/places.routes';
import { trackingRoutes } from './routes/tracking.routes';

export interface HttpDeps {
  readonly config: AppConfig;
  readonly logger: Logger;
  readonly tokens: TokenService;
  readonly pipeline: IngestPipeline;
  readonly users: UserRepository;
  readonly authenticateUser: Authenticate;
  readonly sendFriendRequest: SendFriendRequest;
  readonly acceptFriendRequest: AcceptFriendRequest;
  readonly listIncomingRequests: ListIncomingRequests;
  readonly listFriends: ListFriends;
  readonly findNearbyFriends: FindNearbyFriends;
  readonly setSharingMode: SetSharingMode;
  readonly createPlace: CreatePlace;
  readonly listPlaces: ListPlaces;
  readonly deletePlace: DeletePlace;
}

export function createApp(deps: HttpDeps): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' })); // batches of fixes can be chunky

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // Public: demo login.
  app.use('/api/v1/auth', authRoutes(deps));

  // Everything else requires a bearer token (same token the app's location
  // uploads carry).
  const authed = Router();
  authed.use(authenticate(deps.tokens));
  authed.use('/me', meRoutes(deps));
  authed.use('/friends', friendRoutes(deps));
  authed.use('/places', placeRoutes(deps));
  authed.use('/tracking', trackingRoutes(deps));
  app.use('/api/v1', authed);

  app.use(errorHandler(deps.logger));
  return app;
}
