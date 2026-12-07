import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { createPool } from './pool';
import { loadConfig, loadDotEnvIfPresent } from '../config';
import { logger } from '../logger';

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'migrations');

/**
 * Minimal forward-only migration runner: applies every `*.sql` in filename order
 * that has not been recorded in `_migrations`, each inside its own transaction.
 * No down-migrations by design — rolling forward is the only safe move against a
 * database holding live location history.
 */
export async function migrate(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const { rows } = await pool.query('SELECT 1 FROM _migrations WHERE name = $1', [file]);
    if (rows.length > 0) continue;

    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      logger.info({ file }, 'migration applied');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

/** CLI entry point: `npm run migrate`. */
async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  try {
    await migrate(pool);
    logger.info('migrations up to date');
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err: unknown) => {
    logger.error({ err }, 'migration failed');
    process.exit(1);
  });
}
