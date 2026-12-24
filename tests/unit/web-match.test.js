import { expect, it, vi } from 'vitest';
import { acceptBall, mergeHistory, mergeSnapshot } from '../../apps/web/src/useMatch.js';
import { request } from '../../apps/web/src/api.js';

const ball = (seq, cycleId = 'c1') => ({ type: 'ball', seq, cycleId, matchId: 'demo', innings: 1, score: { runs: seq } });
const initial = { id: 'demo', cursor: 3, balls: [ball(3), ball(2)], commentary: {} };

it('accepts only contiguous live balls and never jumps ahead on a gap', () => {
  expect(acceptBall(initial, ball(3))).toBe(initial);
  expect(acceptBall(initial, ball(5))).toBeNull();
  expect(acceptBall(initial, { ...ball(4), matchId: 'other' })).toBeNull();
  const next = acceptBall(initial, ball(4, 'c2'));
  expect(next.cursor).toBe(4);
  expect(next.balls.map(row => row.seq)).toEqual([4, 3, 2]);
});

it('merges late history without rewinding the cursor or duplicating live balls', () => {
  const state = mergeHistory(acceptBall(initial, ball(4)), [ball(1), ball(2), ball(3)]);
  expect(state.cursor).toBe(4);
  expect(state.balls.map(row => row.seq)).toEqual([4, 3, 2, 1]);
});

it('keeps the latest score and cycle when REST arrives late', () => {
  const snapshot = { lastSeq: 3, cycleId: 'c1', score: { runs: 5 }, teams: [] };
  const event = ball(4, 'c2');
  expect(mergeSnapshot(snapshot, event)).toMatchObject({ lastSeq: 4, cycleId: 'c2', score: { runs: 4 } });
  const newer = { ...snapshot, cycleId: 'c3', lastSeq: 5 };
  expect(mergeSnapshot(newer, event)).toBe(newer);
});

it('sends only bearer and JSON headers when needed and surfaces the API error', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Wait a moment' } }), { status: 429 }));
  vi.stubGlobal('fetch', fetch);
  try {
    await expect(request('/api/matches/demo/chat', { token: 'fan', body: { text: 'Hi' } })).rejects.toThrow('Wait a moment');
    expect(fetch).toHaveBeenCalledWith('/api/matches/demo/chat', expect.objectContaining({
      method: 'POST', body: '{"text":"Hi"}', headers: { Authorization: 'Bearer fan', 'Content-Type': 'application/json' },
    }));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('bounds the feed and retires commentary outside its replay window', () => {
  const history = Array.from({ length: 250 }, (_, i) => ball(i + 1));
  const state = { ...initial, cursor: 250, balls: history.reverse(), commentary: { 1: { text: 'First' }, 2: { text: 'Second' } } };
  const next = acceptBall(state, ball(251));
  expect(next.balls).toHaveLength(250);
  expect(next.balls.at(-1).seq).toBe(2);
  expect(next.commentary).toEqual({ 2: { text: 'Second' } });
});
