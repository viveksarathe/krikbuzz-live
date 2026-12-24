import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { startCommentary } from './modules/commentary/worker.js';
import { createGenerator } from './services/sarvam.js';

const config = readConfig();
const { REDIS_URL } = config;
const { AI_MODE, SARVAM_MODEL, SARVAM_API_KEY } = process.env;
if (AI_MODE !== 'sarvam' || !SARVAM_MODEL || !SARVAM_API_KEY || !REDIS_URL) {
  throw new Error('Enable Sarvam and configure Redis before starting the commentary worker');
}
const pool = createPool(config);
const worker = await startCommentary(pool, createGenerator(process.env), { redis: REDIS_URL, model: SARVAM_MODEL });
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());
await new Promise(resolve => shutdown.signal.addEventListener('abort', resolve, { once: true }));
await worker.close();
await pool.end();
