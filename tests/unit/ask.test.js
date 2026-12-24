import { expect, it } from 'vitest';
import { planSchema } from '../../apps/api/src/modules/ask/plan.js';
import { answerPlan } from '../../apps/api/src/modules/ask/answers.js';

const players = [{ id: 'a', name: 'Ari' }, { id: 'b', name: 'Dev' }, { id: 'c', name: 'Om' }];
const context = { matchId: 'demo', cycleId: 'cycle', asOfSeq: 3, innings: 1, players };
const balls = [
  { seq: 1, innings: 1, over: 1, batterId: 'a', bowlerId: 'c', batRuns: 4, boundary: 4, extraRuns: 0,
    isLegal: true, extraType: 'none', totalRuns: 4, isWicket: false },
  { seq: 2, innings: 1, over: 1, batterId: 'b', bowlerId: 'c', batRuns: 0, extraRuns: 1,
    isLegal: false, extraType: 'wide', totalRuns: 1, isWicket: false },
  { seq: 3, innings: 1, over: 1, batterId: 'b', bowlerId: 'c', batRuns: 4, extraRuns: 0,
    isLegal: true, extraType: 'none', totalRuns: 4, isWicket: false },
];
const top = { tool: 'queryMatchStats', metric: 'batter_runs', groupBy: 'batter', filters: {}, sort: 'desc', limit: 1 };

it('accepts only bounded and compatible plans with no extra fields', () => {
  expect(planSchema.safeParse(top).success).toBe(true);
  for (const invalid of [{ ...top, sql: 'SELECT 1' }, { ...top, groupBy: 'bowler' }, { ...top, limit: 11 },
    { ...top, filters: { overFrom: 9, overTo: 8 } }, { ...top, filters: { innings: 0 } },
    { tool: 'getDeliveries', limit: 21 }, { tool: 'getMatchState', innings: 3 }]) {
    expect(planSchema.safeParse(invalid).success).toBe(false);
  }
});

it('returns joint leaders with exact sources, even when limit is one', () => {
  const result = answerPlan(top, context, balls);
  expect(result.answer).toContain('Ari');
  expect(result.answer).toContain('Dev');
  expect(result.evidence).toMatchObject([
    { playerId: 'a', value: 4, sourceSeqs: [1] },
    { playerId: 'b', value: 4, sourceSeqs: [2, 3] },
  ]);
});

it('counts boundaries explicitly and calculates rates from legal balls and credited runs', () => {
  const metric = (metric, groupBy) => answerPlan({ ...top, metric, groupBy, limit: 2 }, context, balls).evidence;
  expect(metric('fours', 'batter').map(item => item.value)).toEqual([1, 0]);
  expect(metric('economy', 'bowler')[0].value).toBe(27);
  expect(metric('strike_rate', 'batter').map(item => item.value)).toEqual([400, 400]);
  expect(metric('run_rate', 'none')[0].value).toBe(27);
});

it('refuses missing or future evidence instead of fabricating results', () => {
  for (const plan of [{ ...top, filters: { overFrom: 2 } }, { ...top, filters: { playerId: 'missing' } },
    { tool: 'getDeliveries', fromSeq: 4, limit: 1 }, { tool: 'getMatchState', innings: 2 }]) {
    expect(answerPlan(plan, context, balls)).toMatchObject({ status: 'unsupported', evidence: [] });
  }
});

it('groups recorded totals across innings and keeps an explicit delivery range across the switch', () => {
  const fourth = { ...balls[0], seq: 4, innings: 2 };
  const history = [...balls, fourth];
  const pinned = { ...context, innings: 2, asOfSeq: 4 };
  const totals = answerPlan({ ...top, metric: 'total_runs', groupBy: 'innings', limit: 2 }, pinned, history);
  expect(totals.evidence).toMatchObject([{ innings: 1, value: 9 }, { innings: 2, value: 4 }]);
  const latest = answerPlan({ tool: 'getDeliveries', fromSeq: 3, toSeq: 4, limit: 2 }, pinned, history);
  expect(latest.evidence.map(row => row.seq)).toEqual([3, 4]);
});

it('reports the actual span for each innings when a chase ends early', () => {
  const history = [{ ...balls[0], over: 20 }, { ...balls[1], innings: 2, over: 2 }];
  const totals = answerPlan({ ...top, metric: 'total_runs', groupBy: 'innings', limit: 2 }, context, history);
  expect(totals.evidence).toMatchObject([{ innings: 1, overTo: 20 }, { innings: 2, overTo: 2 }]);
  expect(totals.answer).toContain('Innings 2, overs 1–2');
});
