import Redis from 'ioredis';
import { createApp } from './app.js';
import { readAuthConfig, readConfig } from './config.js';
import { createPool } from './db/pool.js';

const config = readConfig();
const authConfig = readAuthConfig();
const pool = createPool(config);
const redis = config.REDIS_URL ? new Redis(config.REDIS_URL, {
  lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0,
  connectTimeout: 3000, commandTimeout: 3000,
}) : null;
redis?.on('error', () => console.error('Redis connection failed'));
redis?.connect().catch(() => { /* readiness remains false until Redis recovers */ });

const app = createApp({
  pool,
  authConfig,
  checkReady: async () => {
    if (!redis || redis.status !== 'ready') return false;
    const [, pong] = await Promise.all([pool.query('SELECT 1'), redis.ping()]);
    return pong === 'PONG';
  }
});
const server = app.listen(config.PORT, '127.0.0.1', () => {
  console.log('Krikbuzz API listening on http://127.0.0.1:' + config.PORT);
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10000).unref();
  server.close(async () => {
    redis?.disconnect();
    await pool.end();
    clearTimeout(deadline);
    process.exitCode = 0;
  });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
