import { z } from 'zod';

/**
 * Typed, validated runtime configuration. Reads a local `.env` when present
 * (Node's built-in loader — no dotenv dependency) and fails fast at startup if
 * anything required is missing or malformed, so the process never limps along
 * in a half-configured state.
 */
const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  // Optional. When set, the server switches to the horizontally-scalable
  // adapters: Socket.IO Redis adapter (cross-instance fan-out), Redis GEO for
  // live driver positions, Redis Streams to decouple ingest from persistence,
  // and a shared snapshot cache. Unset → in-memory/Postgres single-node default.
  REDIS_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(1),
  TRACKING_BROADCAST_THROTTLE_MS: z.coerce.number().int().nonnegative().default(1000),
  ETA_AVERAGE_SPEED_MPS: z.coerce.number().positive().default(8),
});

export type AppConfig = Readonly<z.infer<typeof schema>>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return Object.freeze(parsed.data);
}

/** Load `.env` into process.env if the file exists. No-op in production. */
export function loadDotEnvIfPresent(path = '.env'): void {
  try {
    process.loadEnvFile(path);
  } catch {
    // No .env file — rely on the real environment.
  }
}
