import { budgetedSarvamRequest } from './services/sarvam-budget.js';
import Redis from 'ioredis';
import { createModerator, createPlanner } from './services/sarvam.js';
import { trackViewers } from './realtime/viewers.js';
import { attachRealtime } from './realtime/hub.js';
import { createApp } from './app.js';
import { readAuthConfig, readCommentaryMode, readConfig } from './config.js';
import { createPool } from './db/pool.js';

const config = readConfig();
const viewerOnly = readCommentaryMode() === 'viewer-only';
const authConfig = readAuthConfig();
const pool = createPool(config);
const sarvamRequest = budgetedSarvamRequest(pool);
const redis = config.REDIS_URL ? new Redis(config.REDIS_URL, {
  lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0,
  connectTimeout: 3000, commandTimeout: 3000,
}) : null;
redis?.on('error', () => console.error('Redis connection failed'));
redis?.connect().catch(() => { /* readiness remains false until Redis recovers */ });

const app = createApp({
  pool,
  authConfig,
  redis,
  pushKey: process.env.PUSH_VAPID_PUBLIC_KEY,
  moderate: createModerator(process.env, sarvamRequest),
  planQuestion: createPlanner(process.env, sarvamRequest),
  checkReady: async () => {
    if (!redis || redis.status !== 'ready' || !hub.ready()) return false;
    const [, pong] = await Promise.all([pool.query('SELECT 1'), redis.ping()]);
    return pong === 'PONG';
  }
});
const server = app.listen(config.PORT, config.API_HOST, () => {
  console.log('Krikbuzz API listening on http://' + config.API_HOST + ':' + config.PORT);
});

const subscriber = redis?.duplicate({ lazyConnect: false, enableOfflineQueue: true });
subscriber?.on('error', () => console.error('Redis subscription failed'));
const onViewers = redis && viewerOnly ? trackViewers(redis) : undefined;
const hub = attachRealtime(server, { pool, subscriber, origin: config.APP_ORIGIN, onViewers });

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10000).unref();
  hub.close();
  subscriber?.disconnect();
  server.close(async () => {
    redis?.disconnect();
    await pool.end();
    clearTimeout(deadline);
    process.exitCode = 0;
  });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
