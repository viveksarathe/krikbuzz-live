import Redis from 'ioredis';
import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { runDispatcher } from './realtime/outbox.js';

const config = readConfig();
if (!config.REDIS_URL) throw new Error('REDIS_URL is required for outbox dispatch');
const pool = createPool(config);
const redis = new Redis(config.REDIS_URL, {
  enableOfflineQueue: false, maxRetriesPerRequest: 0, commandTimeout: 3000, connectTimeout: 3000,
});
redis.on('error', () => console.error('Outbox Redis connection failed'));
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

try {
  await runDispatcher(pool, event => redis.publish('krikbuzz:events', JSON.stringify(event)), shutdown.signal);
} finally {
  redis.disconnect();
  await pool.end();
}
