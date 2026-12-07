import { Pool } from 'pg';

/** A single shared connection pool. Created in the composition root, closed on shutdown. */
export function createPool(databaseUrl: string): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
  });
}
