import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { runSimulator } from './modules/match/simulator.js';

const config = readConfig();
const pool = createPool(config);
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

try {
  await runSimulator(pool, { signal: shutdown.signal, intervalMs: config.SIM_INTERVAL_MS });
} finally {
  await pool.end();
}
