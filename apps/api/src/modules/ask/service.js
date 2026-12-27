import { randomUUID } from 'node:crypto';
import { ambiguousStat, matchesQuestion, needsPerformanceMetric, planCommonQuestion, recentWindow } from './common-questions.js';
import { answerPlan } from './answers.js';
import { planSchema } from './plan.js';

const attempt = `
  local clock = redis.call('TIME')
  local now = clock[1] * 1000 + math.floor(clock[2] / 1000)
  local key = KEYS[1]
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - 60000)
  if redis.call('ZCARD', key) >= 10 then
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    return tonumber(oldest[2]) + 60000 - now
  end
  redis.call('ZADD', key, now, ARGV[1])
  redis.call('PEXPIRE', key, 61000)
  return 0
`;

async function rateLimit(redis, userId) {
  const waitMs = await redis.eval(attempt, 1, `ask:rate:${userId}`, randomUUID());
  if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 60000) throw new Error('Invalid rate limiter response');
  return Math.ceil(waitMs / 1000);
}

async function checkpoint(pool, matchId) {
  const { rows: [match] } = await pool.query(`
    SELECT m.id AS "matchId", m.current_cycle_id AS "cycleId", m.last_seq AS "asOfSeq",
      c.current_innings AS innings,
      (SELECT json_agg(json_build_object('id', p.id, 'name', p.name, 'teamId', p.team_id) ORDER BY p.id)
       FROM players p WHERE p.team_id IN (m.home_team_id, m.away_team_id)) AS players,
      (SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY t.id)
       FROM teams t WHERE t.id IN (m.home_team_id, m.away_team_id)) AS teams
    FROM matches m LEFT JOIN match_cycles c ON c.id = m.current_cycle_id
    WHERE m.id = $1`, [matchId]);
  if (!match) return null;
  match.asOfSeq = Number(match.asOfSeq);
  if (!Number.isSafeInteger(match.asOfSeq)) throw new Error('Invalid match sequence');
  return match;
}

export async function askMatch({ pool, redis, planQuestion }, matchId, userId, question) {
  const context = await checkpoint(pool, matchId);
  if (!context) return null;
  const retryAfter = await rateLimit(redis, userId);
  if (retryAfter) return { retryAfter };
  const { asOfSeq, cycleId } = context;
  const refusal = { tool: 'unsupported' };
  const respond = (plan, balls = []) => ({ ...answerPlan(plan, context, balls), asOfSeq, cycleId });
  if (!cycleId) return respond(refusal);
  if (needsPerformanceMetric(question)) return {
    status: 'unsupported',
    answer: 'Best or worst depends on the stat. Try “Who scored the fewest runs?” or “Who took the most wickets?”',
    evidence: [], asOfSeq, cycleId,
  };

  // Common requests use the same evidence engine without a provider call. For
  // other wording the LLM selects a calculation from public roster facts.
  const window = recentWindow(question);
  const clarify = { ...respond(refusal), answer: 'Please specify one stat and a range of 1 to 20 completed overs in one innings.' };
  if (window && (window.count < 1 || window.count > 20)) return clarify;
  const common = planCommonQuestion(question, context.players ?? []);
  if (!common && ambiguousStat(question)) return clarify;
  const parsed = planSchema.safeParse(common ?? await planQuestion(question, structuredClone(context)));
  if (!parsed.success || parsed.data.tool === 'unsupported') return respond(refusal);
  if (window && parsed.data.filters?.lastOvers !== window.count) return clarify;
  if (!common && !matchesQuestion(question, parsed.data, context.players ?? [])) {
    return { ...respond(refusal), answer: 'I couldn’t verify the requested stat. Try a single question like “How many wickets in the last 3 overs?”' };
  }
  const { rows } = await pool.query(`
    SELECT event_payload FROM balls
    WHERE match_id = $1 AND cycle_id = $2 AND seq <= $3 ORDER BY seq LIMIT 321`, [matchId, cycleId, asOfSeq]);
  // The simulator permits at most two extra deliveries per over, in two 20-over innings.
  if (rows.length > 320) return respond(refusal);
  return respond(parsed.data, rows.map(row => row.event_payload));
}
