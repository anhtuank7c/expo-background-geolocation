import Redis from 'ioredis';

/**
 * The Redis connections the scale-out adapters need. Socket.IO's Redis adapter
 * requires a dedicated pub and sub pair; a blocking `XREADGROUP` needs its own
 * connection too (it parks the socket), so it must not be shared with
 * request/response traffic.
 */
export interface RedisClients {
  general: Redis;
  adapterPub: Redis;
  adapterSub: Redis;
  streamBlocking: Redis;
  closeAll(): Promise<void>;
}

export function createRedisClients(url: string): RedisClients {
  // `maxRetriesPerRequest: null` keeps blocking commands (XREADGROUP BLOCK) and
  // the adapter's subscriber from erroring out while parked.
  const general = new Redis(url, { maxRetriesPerRequest: null });
  const adapterPub = general.duplicate();
  const adapterSub = general.duplicate();
  const streamBlocking = general.duplicate();

  return {
    general,
    adapterPub,
    adapterSub,
    streamBlocking,
    async closeAll(): Promise<void> {
      await Promise.allSettled(
        [general, adapterPub, adapterSub, streamBlocking].map((c) => c.quit()),
      );
    },
  };
}
