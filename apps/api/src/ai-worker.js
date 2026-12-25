import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { startCommentary } from './modules/commentary/worker.js';
import { activeAiBackend, createGenerator, createHighlightSelector } from './services/ai.js';
import { runDispatcher } from './realtime/outbox.js';
import { processSummary, summaryRequestType } from './modules/summaries/service.js';

const config = readConfig();
const { REDIS_URL } = config;
const backend = activeAiBackend(process.env);
if (!backend || !REDIS_URL) {
  throw new Error('Configure an AI backend and Redis before starting the commentary worker');
}
const pool = createPool(config);
const worker = await startCommentary(pool, createGenerator(process.env), { redis: REDIS_URL, model: backend.model });
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());
const select = createHighlightSelector(process.env);
async function selectWithCooldown(candidates) {
  try {
    return await select(candidates);
  } catch (error) {
    await worker.pauseOnProviderError(error);
    throw error;
  }
}
const summaries = runDispatcher(pool, ({ payload }, attempts) =>
  processSummary(pool, selectWithCooldown, payload, attempts, backend.model),
shutdown.signal, { types: [summaryRequestType], limit: 1, pollMs: 1000,
  includeAttempts: true, isPaused: worker.providerPaused });
await new Promise(resolve => shutdown.signal.addEventListener('abort', resolve, { once: true }));
try {
  await summaries;
} finally {
  await worker.close();
}
await pool.end();
