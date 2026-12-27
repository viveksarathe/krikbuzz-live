import { maxDemoIntervalMs } from '../../config.js';
import { chooseDelivery } from './generator.js';
import { advanceDelivery, initializeMatch } from './service.js';

function pause(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

// Session ownership and the score transaction must live on the same connection.
// Never return a session with a held lock (or uncertain lock state) to the pool.
async function tryLead(pool) {
  const client = await pool.connect();
  let lost = false;
  const invalidate = () => { lost = true; };
  client.on('error', invalidate);
  client.on('end', invalidate);
  try {
    const { rows: [row] } = await client.query(`
      SELECT pg_try_advisory_lock(hashtext(current_schema()), hashtext('simulator:demo')) AS acquired`);
    if (!row.acquired) {
      client.off('error', invalidate);
      client.off('end', invalidate);
      client.release();
      return null;
    }
    // withTransaction releases its checkout after each tick; this worker owns
    // the underlying session until shutdown, disconnect or a failed tick.
    return {
      connect() {
        if (lost) throw new Error('Simulator connection lost');
        return { query: client.query.bind(client), release(destroy) { if (destroy) lost = true; } };
      },
      close() { client.release(true); },
    };
  } catch (error) {
    client.release(true);
    throw error;
  }
}

export async function runSimulator(pool, {
  signal, intervalMs = 2000, lookahead, onError = () => console.error('Simulator unavailable, retrying'),
}) {
  let leader;
  let retryMs = intervalMs;
  let needsOpening = true;
  try {
    while (!signal.aborted) {
      const started = performance.now();
      let delay;
      try {
        let tickMs = intervalMs;
        leader ??= await tryLead(pool);
        if (signal.aborted) break;
        if (leader) {
          const opening = needsOpening && await initializeMatch(leader, 'demo');
          if (needsOpening && !opening) throw new Error('Seed the demo before running the simulator');
          needsOpening = false;
          let newOver = opening?.created;
          if (!opening?.created) {
            const event = await advanceDelivery(leader, 'demo', lookahead?.choose ?? chooseDelivery);
            if (!event) throw new Error('Seed the demo before running the simulator');
            lookahead?.afterCommit();
            if (event.cycleCompleted) await initializeMatch(leader, 'demo');
            newOver = event.overCompleted || event.inningsCompleted;
          }
          // Give fans extra time before the first delivery at the live cadence.
          if (newOver && intervalMs >= 2000) tickMs = maxDemoIntervalMs;
        }
        retryMs = intervalMs;
        const elapsed = performance.now() - started;
        delay = elapsed >= tickMs ? tickMs : tickMs - elapsed;
      } catch (error) {
        lookahead?.reset();
        leader?.close();
        leader = null;
        needsOpening = true;
        onError(error);
        delay = retryMs;
        retryMs = Math.min(8000, retryMs * 2);
      }
      if (!signal.aborted) await pause(delay, signal);
    }
  } finally {
    leader?.close();
  }
}
