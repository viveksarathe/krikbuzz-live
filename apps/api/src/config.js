import { z } from 'zod';

// Leave room below the three-second delivery requirement for timer and database jitter.
export const maxDemoIntervalMs = 2750;

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().url().optional(),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  REDIS_URL: z.string().url().optional(),
  SIM_INTERVAL_MS: z.coerce.number().int().min(1).max(3000)
    .transform(ms => Math.min(ms, maxDemoIntervalMs)).default(2000),
  DB_POOL_MAX: z.coerce.number().int().positive().max(50).default(5),
});

export function readConfig(env = process.env) {
  return parseConfig(schema, env);
}

const authSchema = z.object({
  JWT_SECRET: z.string().regex(/^[A-Za-z0-9_-]+$/).refine(value => {
    const bytes = Buffer.from(value, 'base64url');
    return bytes.length >= 32 && bytes.toString('base64url') === value;
  }),
  FAN_JWT_TTL: z.string().regex(/^[1-9][0-9]{0,7}[smhd]$/).optional(),
  JWT_TTL: z.string().regex(/^[1-9][0-9]{0,7}[smhd]$/).default('1h'),
});

export function readAuthConfig(env = process.env) {
  const { JWT_SECRET, JWT_TTL, FAN_JWT_TTL } = parseConfig(authSchema, env);
  return { secret: Buffer.from(JWT_SECRET, 'base64url'), ttl: JWT_TTL, fanTtl: FAN_JWT_TTL ?? env.JWT_TTL ?? '24h' };
}

function parseConfig(configSchema, env) {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error('Invalid configuration: ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', '));
  }
  return parsed.data;
}

export function readCommentaryMode(env = process.env) {
  const mode = env.COMMENTARY_MODE ?? 'continuous';
  if (mode !== 'continuous' && mode !== 'viewer-only') {
    throw new Error('COMMENTARY_MODE must be continuous or viewer-only');
  }
  return mode;
}
