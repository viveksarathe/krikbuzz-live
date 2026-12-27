import { planCommonQuestion } from '../../apps/api/src/modules/ask/common-questions.js';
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

it('composes metrics and rankings with the same completed over window', () => {
  const history = [...balls.slice(0, 2), { ...balls[2], overCompleted: true },
    { ...balls[0], seq: 4, over: 2, isWicket: true }];
  for (const [question, value] of [
    ['total runs in the previous over', 9], ['extras in the last one over', 1],
    ['wickets in last over', 0], ['how many fours in last over', 1],
    ['run rate in the last over', 27], ['who hit the most fours in the last over', 1],
    ['who scored the most runs in the last over', 4],
  ]) {
    const plan = planSchema.parse(planCommonQuestion(question, players));
    const result = answerPlan(plan, { ...context, asOfSeq: 4 }, history);
    expect(result.evidence[0].value, question).toBe(value);
    expect(result.evidence.flatMap(row => row.sourceSeqs)).not.toContain(4);
  }
});

it('distinguishes whole match totals from current innings and keeps windows within the innings', () => {
  const history = [...balls, { ...balls[0], innings: 2, seq: 4 }];
  const query = q => answerPlan(planSchema.parse(planCommonQuestion(q, players)), { ...context, innings: 2, asOfSeq: 4 }, history);
  expect(query('total runs in the match').evidence[0]).toMatchObject({ value: 13, scope: 'match' });
  expect(query('total runs').evidence[0].value).toBe(4);
  expect(query('total runs in the first innings').evidence[0].value).toBe(9);
  expect(query('last 3 overs total runs').status).toBe('unsupported');
});

it('rejects conflicting and unbounded windows', () => {
  for (const filters of [{ lastOvers: 21 }, { lastOvers: 0 }, { lastOvers: 2, overFrom: 1 }]) {
    expect(planSchema.safeParse({ ...top, filters }).success).toBe(false);
  }
  expect(planSchema.safeParse({ ...top, filters: { lastOvers: 1 }, scope: 'match' }).success).toBe(false);
});

it('calculates the chase from legal deliveries at the snapshot', () => {
  const plan = planSchema.parse(planCommonQuestion('How many runs needed to win?', players));
  const score = { runs: 38, target: 152, wickets: 3, legalBalls: 35, overs: '5.5', runRate: 6.51 };
  const result = answerPlan(plan, { ...context, innings: 2 }, [{ ...balls[0], innings: 2, score }]);
  expect(result.answer).toBe('114 runs needed from 85 balls. Target 152. Required run rate 8.05.');
});

it('isolates innings, inclusive endpoints and credited boundaries at the pinned sequence', () => {
  const six = { ...balls[0], batRuns: 6, totalRuns: 6, boundary: 6 };
  const history = [
    six, { ...six, seq: 2, over: 2 }, { ...six, seq: 3, over: 3, batterId: 'b', overCompleted: true },
    { ...six, seq: 4, over: 4 }, { ...six, seq: 5, innings: 2 },
    { ...balls[1], seq: 6, innings: 2, boundary: 4, totalRuns: 5, extraRuns: 5 },
    { ...balls[0], seq: 7, innings: 2 }, { ...six, seq: 8, innings: 2 },
  ];
  const query = q => answerPlan(planSchema.parse(planCommonQuestion(q, players)),
    { ...context, innings: 2, asOfSeq: 7 }, history).evidence[0];
  expect(query('2 to 3 over sixs in 1st innings')).toMatchObject({ value: 2, sourceSeqs: [2, 3] });
  expect(query('sixes in overs 2 to 3 of the 1st innings').value).toBe(2);
  expect(query('6s in first 3 overs of the first innings').value).toBe(3);
  expect(query('4s in inns 2')).toMatchObject({ value: 1, sourceSeqs: [5, 6, 7] });
  expect(query('6s')).toMatchObject({ value: 1, sourceSeqs: [5, 6, 7] });
  expect(query('total sixes in match').value).toBe(5);
});

it('keeps a named batter and the requested range together', () => {
  const player = { id: '9dabc772-f58b-40c3-8c24-d68afec044cb', name: 'Ari Vale' };
  const plan = planSchema.parse(planCommonQuestion('Ari Vale 6s in 2nd inn overs 1-5', [player]));
  expect(plan).toMatchObject({ metric: 'sixes', groupBy: 'none',
    filters: { playerId: player.id, innings: 2, overFrom: 1, overTo: 5 } });
});
