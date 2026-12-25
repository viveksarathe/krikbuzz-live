import { EventEmitter } from 'node:events';
import * as service from '../../apps/api/src/modules/match/service.js';
import { afterEach, expect, it, vi } from 'vitest';
import { fromDraw } from '../../apps/api/src/modules/match/generator.js';
import { scoreDelivery } from '../../apps/api/src/modules/match/scoring.js';
import { runSimulator } from '../../apps/api/src/modules/match/simulator.js';

const players = Array.from({ length: 22 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
function fixture(target, freeHitPending, wides = 0) {
  return {
    battingOrder: players.slice(0, 11), bowlingSquad: players.slice(11),
    innings: {
      number: target ? 2 : 1, status: 'live', runs: 5, extras: wides, wickets: 0, legalBalls: 2, target,
      strikerId: players[0], nonStrikerId: players[1], bowlerId: players[11], nextBatterIndex: 2, freeHitPending,
    },
    over: { number: 1, status: 'locked', runs: 5, legalBalls: 2, deliveries: 2 + wides },
  };
}

it('respects chase and free-hit rules for every possible draw', () => {
  const outcomes = new Set();
  for (const state of [fixture(null, false), fixture(6, true), fixture(7, false), fixture(null, true, 2)]) {
    for (let seq = 1; seq <= 256; seq++) {
      const delivery = fromDraw(state, [seq - 1, seq % 2]);
      const { ball } = scoreDelivery(state, delivery);
      if (state.innings.freeHitPending) expect(ball.isWicket).toBe(false);
      if (state.over.deliveries === 4) expect(ball.isLegal).toBe(true);
      outcomes.add(ball.isWicket ? 'wicket' : ball.extraType === 'none' ? ball.batRuns : ball.extraType);
    }
  }
  expect(outcomes).toEqual(new Set([0, 1, 2, 3, 4, 6, 'wicket', 'wide', 'no_ball']));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('retries connection failures with a bounded delay and cancels the pending timer on stop', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const onError = vi.fn();
  const pool = { connect: vi.fn().mockRejectedValue(new Error('offline')) };
  const worker = runSimulator(pool, { signal: controller.signal, onError });
  await vi.advanceTimersByTimeAsync(1999);
  expect(onError).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(onError).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(4000);
  expect(onError).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(16000);
  expect(onError).toHaveBeenCalledTimes(5);
  controller.abort();
  await worker;
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  { intervalMs: undefined, boundary: 3000, ordinary: 2000 },
  { intervalMs: 2500, boundary: 3000, ordinary: 2500 },
  { intervalMs: 20, boundary: 20, ordinary: 20 },
])('allows $boundary ms for a new over and $ordinary ms between ordinary deliveries', async ({
  intervalMs, boundary, ordinary,
}) => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const client = Object.assign(new EventEmitter(), {
    query: vi.fn().mockResolvedValue({ rows: [{ acquired: true }] }),
    release: vi.fn(),
  });
  vi.spyOn(service, 'initializeMatch').mockResolvedValue({ created: true });
  const advance = vi.spyOn(service, 'advanceDelivery')
    .mockResolvedValueOnce({ seq: 1, isLegal: false })
    .mockResolvedValueOnce({ seq: 2, overCompleted: true })
    .mockResolvedValueOnce({ seq: 3, inningsCompleted: true })
    .mockResolvedValueOnce({ seq: 4, inningsCompleted: true, cycleCompleted: true })
    .mockResolvedValue({ seq: 5 });
  const worker = runSimulator({ connect: async () => client }, { signal: controller.signal, intervalMs });
  try {
    for (const [count, wait] of [boundary, ordinary, boundary, boundary, boundary].entries()) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(advance).toHaveBeenCalledTimes(count);
      await vi.advanceTimersByTimeAsync(1);
      expect(advance).toHaveBeenCalledTimes(count + 1);
    }
  } finally {
    controller.abort();
    await worker;
  }
});

it('awaits each tick, skips missed deadlines and drains the in-flight delivery on stop', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const client = Object.assign(new EventEmitter(), {
    query: vi.fn().mockResolvedValue({ rows: [{ acquired: true }] }),
    release: vi.fn(),
  });
  const tick = Promise.withResolvers();
  const last = Promise.withResolvers();
  vi.spyOn(service, 'initializeMatch').mockResolvedValue({ created: false });
  const advance = vi.spyOn(service, 'advanceDelivery')
    .mockReturnValueOnce(tick.promise)
    .mockReturnValueOnce(last.promise);
  const worker = runSimulator({ connect: async () => client }, { signal: controller.signal });
  await vi.advanceTimersByTimeAsync(5100);
  expect(advance).toHaveBeenCalledTimes(1);
  tick.resolve({ seq: 1 });
  await vi.advanceTimersByTimeAsync(1999);
  expect(advance).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(advance).toHaveBeenCalledTimes(2);
  controller.abort();
  expect(client.release).not.toHaveBeenCalled();
  last.resolve({ seq: 2 });
  await worker;
  expect(client.release).toHaveBeenCalledExactlyOnceWith(true);
  expect(vi.getTimerCount()).toBe(0);
});
