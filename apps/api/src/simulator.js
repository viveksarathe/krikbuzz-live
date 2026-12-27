import Redis from 'ioredis';
import { readConfig, readCommentaryMode } from './config.js';
import { createPool } from './db/pool.js';
import { runSimulator } from './modules/match/simulator.js';
import { createLookahead } from './modules/commentary/lookahead.js';
import { viewingSince } from './realtime/viewers.js';
import { createGenerator } from './services/sarvam.js';
import { budgetedSarvamRequest } from './services/sarvam-budget.js';

const config = readConfig();
const pool = createPool(config);
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

let redis;
let lookahead;
if (process.env.COMMENTARY_LOOKAHEAD === '1' && process.env.AI_MODE === 'sarvam' &&
    config.REDIS_URL && process.env.SARVAM_API_KEY && process.env.SARVAM_MODEL) {
  redis = new Redis(config.REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: 0, commandTimeout: 1000 });
  redis.on('error', () => {});
  const viewerOnly = readCommentaryMode() === 'viewer-only';
  const cooldownKey = 'krikbuzz-commentary:provider-cooldown';
  const hasViewers = async () => Number.isFinite(await viewingSince(redis, 'demo'));
  let pauseUntil = 0;
  lookahead = createLookahead({
    generate: createGenerator(process.env, budgetedSarvamRequest(pool)),
    model: process.env.SARVAM_MODEL,
    canGenerate: async () => Date.now() >= pauseUntil && redis.status === 'ready' &&
      !await redis.exists(cooldownKey) && (!viewerOnly || await hasViewers()),
    onProviderError: error => {
      pauseUntil = Date.now() + (error.retryAfterMs || 30000);
      console.error('Lookahead commentary unavailable; publishing score updates');
    },
  });
}
try {
  await runSimulator(pool, { signal: shutdown.signal, intervalMs: config.SIM_INTERVAL_MS, lookahead });
} finally {
  await lookahead?.drain();
  redis?.disconnect();
  await pool.end();
}
