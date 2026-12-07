import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { buildContainer } from './composition';
import { loadConfig, loadDotEnvIfPresent } from './infrastructure/config';
import { createPool } from './infrastructure/db/pool';
import { migrate } from './infrastructure/db/migrate';
import { logger } from './infrastructure/logger';

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfig();

  const pool = createPool(config.DATABASE_URL);
  await migrate(pool); // idempotent; keeps a fresh checkout one command from running

  // Create the realtime server detached, wire the app around it, then attach it
  // to the HTTP server. `io.attach` chains Express as the fall-through request
  // handler for non-`/socket.io/` paths — attaching both as separate `request`
  // listeners would make each request be handled twice.
  const io = new Server({ cors: { origin: '*' } });
  const { app } = buildContainer({ config, pool, io, logger });
  const httpServer = createServer(app);
  io.attach(httpServer);

  httpServer.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'food-delivery server listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    io.close();
    httpServer.close(() => {
      void pool.end().then(() => process.exit(0));
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  logger.error({ err }, 'failed to start');
  process.exit(1);
});
