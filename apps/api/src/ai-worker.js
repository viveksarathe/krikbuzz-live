import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { startCommentary } from './modules/commentary/worker.js';
import { createGenerator, createHighlightSelector } from './services/sarvam.js';
import { runDispatcher } from './realtime/outbox.js';
import { processSummary, summaryRequestType } from './modules/summaries/service.js';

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
const select = createHighlightSelector(process.env);
const summaries = runDispatcher(pool, ({ payload }, attempts) => processSummary(pool, select, payload, attempts, SARVAM_MODEL),
  shutdown.signal, { types: [summaryRequestType], limit: 1, pollMs: 1000, includeAttempts: true });
await new Promise(resolve => shutdown.signal.addEventListener('abort', resolve, { once: true }));
await Promise.all([worker.close(), summaries]);
await pool.end();
