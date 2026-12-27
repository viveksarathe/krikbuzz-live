import { chooseDelivery } from '../match/generator.js';
import { generatePreparedLines, scoreUpdate } from './service.js';

const batchSize = 12;
const refillAt = 6;

// Only the simulator leader owns this private queue. No planned ball is written
// to storage or exposed to fans until the normal scoring transaction commits it.
export function createLookahead({ generate, model, canGenerate, onProviderError }) {
  let queue = [];
  let staged;
  let expectedSeq;
  let cycle;
  let inFlight;

  function reset() {
    queue = [];
    staged = undefined;
    expectedSeq = undefined;
    cycle = undefined;
  }

  function choose(state, { cycleId, seq, names, project }) {
    if (cycleId !== cycle || seq !== expectedSeq) reset();
    cycle = cycleId;
    expectedSeq = seq + 1;

    const entry = queue.shift();
    const delivery = entry?.delivery ?? chooseDelivery(state);
    const projected = project(state, delivery);
    const nameBall = (ball, ballSeq) => ({
      ...ball, seq: ballSeq, batter: names.get(ball.batterId), bowler: names.get(ball.bowlerId),
    });
    const ball = nameBall(projected.ball, seq);

    // When the first ball is due, freeze incomplete batches as score updates.
    // A late provider response never changes a batch once playback has begun.
    if (entry?.batch && !entry.batch.lines) entry.batch.lines = new Map();

    if (queue.length <= refillAt && !inFlight && projected.next) {
      let next = projected.next;
      for (const queued of queue) next = project(next, queued.delivery).next;
      const batch = { balls: [], lines: null };
      for (let i = 0; i < batchSize && next; i++) {
        const future = chooseDelivery(next);
        const result = project(next, future);
        batch.balls.push(nameBall(result.ball, seq + queue.length + 1));
        queue.push({ delivery: future, batch });
        next = result.next;
      }
      if (batch.balls.length) staged = batch;
    }

    const prepared = entry?.batch.lines.get(seq);
    return { ...delivery, preparedCommentary: prepared ?? scoreUpdate(ball) };
  }

  function afterCommit() {
    const batch = staged;
    staged = undefined;
    if (!batch) return;
    inFlight = (async () => {
      if (!await canGenerate()) return;
      const lines = await generatePreparedLines(batch.balls, generate, model);
      batch.lines ??= lines;
    })().catch(onProviderError).finally(() => {
      batch.lines ??= new Map();
      inFlight = undefined;
    });
  }

  return { choose, afterCommit, reset, drain: () => inFlight };
}
