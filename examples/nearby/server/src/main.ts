import { createServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { buildContainer } from './composition';
import { loadConfig, loadDotEnvIfPresent } from './infrastructure/config';
import { createPool } from './infrastructure/db/pool';
import { migrate } from './infrastructure/db/migrate';
import { logger } from './infrastructure/logger';
import { createRedisClients, type RedisClients } from './infrastructure/redis/clients';

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfig();

  const pool = createPool(config.DATABASE_URL);
  await migrate(pool); // idempotent; keeps a fresh checkout one command from running

  // Create the realtime server detached, wire the app around it, then attach it
  // to the HTTP server. `io.attach` chains Express as the fall-through request
  // handler for non-`/socket.io/` paths.
  const io = new Server({ cors: { origin: '*' } });

  let redis: RedisClients | undefined;
  if (config.REDIS_URL) {
    redis = createRedisClients(config.REDIS_URL);
    // Cross-instance fan-out: a presence emit on any instance reaches every
    // friend's socket, whichever instance they are connected to.
    io.adapter(createAdapter(redis.adapterPub, redis.adapterSub));
    logger.info('scale-out mode: Redis adapter, presence hash + GEO, and Redis Streams ingest');
  }

  const { app, pipeline, gateway } = buildContainer({ config, pool, io, logger, redis });
  const httpServer = createServer(app);
  io.attach(httpServer);

  await pipeline.start();

  httpServer.listen(config.PORT, () => {
    logger.info({ port: config.PORT, scaleOut: Boolean(redis) }, 'nearby server listening');
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    void (async (): Promise<void> => {
      gateway.stop();
      await pipeline.stop();
      io.close();
      httpServer.close();
      await pool.end();
      await redis?.closeAll();
      process.exit(0);
    })();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  logger.error({ err }, 'failed to start');
  process.exit(1);
});
