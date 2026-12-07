import { z } from 'zod';

/**
 * Typed, validated runtime configuration. Reads a local `.env` when present
 * (Node's built-in loader) and fails fast if anything required is missing.
 */
const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4100),
  DATABASE_URL: z.string().url(),
  // Optional. When set, the server uses the scale-out adapters (Socket.IO Redis
  // adapter for cross-instance fan-out, Redis hash + GEO for presence/proximity).
  REDIS_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(1),
  // Presence can update often while a friend is moving; coalesce per user to at
  // most one broadcast per this window.
  PRESENCE_BROADCAST_THROTTLE_MS: z.coerce.number().int().nonnegative().default(2000),
  // Default radius for the "who's nearby" query.
  NEARBY_RADIUS_METRES: z.coerce.number().positive().default(1500),
});

export type AppConfig = Readonly<z.infer<typeof schema>>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return Object.freeze(parsed.data);
}

export function loadDotEnvIfPresent(path = '.env'): void {
  try {
    process.loadEnvFile(path);
  } catch {
    // No .env file — rely on the real environment.
  }
}
