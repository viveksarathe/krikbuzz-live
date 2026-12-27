import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';

const lineSchema = z.strictObject({
  seq: z.int().positive(),
  text: z.string().trim().min(1).max(220),
});
const response = z.array(lineSchema).min(1).max(2);

function render(ball, templateId) {
  const { totalRuns, score, dismissalType, extraType, boundary, batter, bowler } = ball;
  const runs = totalRuns === 1 ? '1 run' : totalRuns + ' runs';
  const result = dismissalType ? batter + ' out ' + dismissalType
    : extraType !== 'none' ? extraType.replaceAll('_', ' ') + ', ' + runs
    : boundary ? 'Boundary for ' + runs : runs;
  if (templateId === 'score') return result + '. Score ' + score.runs + '/' + score.wickets + '.';
  if (templateId === 'players') return bowler + ' to ' + batter + ': ' + result + '.';
  return result + '.';
}

// Keep the outcome authoritative and constrain prose to the facts for this delivery.
export function commentaryFacts(ball) {
  return {
    seq: ball.seq,
    batter: ball.batter,
    bowler: ball.bowler,
    ...ball.description,
    outcome: render(ball, 'brief').slice(0, -1),
  };
}

const connectiveWords = new Set(
  'a an and at ball before bowls comes delivers delivery goes in it of on the this to with from plays sends gets is for'.split(' '),
);

export function validateCommentary(text, facts) {
  const normalized = text.toLowerCase();
  if (!normalized.endsWith('.') || /[.!?]/.test(normalized.slice(0, -1))) {
    throw new Error('Expected one commentary sentence');
  }
  const words = value => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const allowed = new Set(Object.values(facts).filter(value => typeof value === 'string').flatMap(words));
  const outcome = facts.outcome.toLowerCase();
  if (!normalized.endsWith(outcome + '.') ||
      words(text).some(word => !allowed.has(word) && !connectiveWords.has(word))) {
    throw new Error('Commentary contains unsupported delivery details');
  }
  return text;
}

export function scoreUpdate(ball) {
  return { text: render(ball, 'score'), source: 'fallback', model: null };
}

export async function generatePreparedLines(balls, generate, model) {
  const facts = balls.map(commentaryFacts);
  const output = await generate(structuredClone(facts));
  if (!Array.isArray(output)) return new Map();
  const lines = new Map();
  const seen = new Set();
  for (const entry of output) {
    const parsed = lineSchema.safeParse(entry);
    if (!parsed.success) continue;
    const { seq, text } = parsed.data;
    const fact = facts.find(item => item.seq === seq);
    if (!fact) continue;
    if (seen.has(seq)) {
      lines.delete(seq);
      continue;
    }
    seen.add(seq);
    try {
      lines.set(seq, { text: validateCommentary(text, fact), source: 'ai', model });
    } catch {
      // This delivery keeps its score update. Other valid lines are still usable.
    }
  }
  return lines;
}

export async function pending(pool, { matchId, cycleId, viewerOnly = false }) {
  const { rows } = await pool.query(`
    SELECT b.event_payload AS ball, batter.name AS batter, bowler.name AS bowler,
      b.committed_at <= clock_timestamp() - interval '2500 milliseconds' AS due,
      b.committed_at AS committed, b.committed_at >= clock_timestamp() - interval '8 seconds' AS recent
    FROM balls b JOIN players batter ON batter.id = b.batter_id
    JOIN players bowler ON bowler.id = b.bowler_id
    LEFT JOIN ball_commentary c ON c.match_id = b.match_id AND c.seq = b.seq
    LEFT JOIN commentary_attempts a ON a.match_id = b.match_id AND a.seq = b.seq
    WHERE b.match_id = $1 AND b.cycle_id = $2 AND c.seq IS NULL
      AND ($3::boolean OR a.seq IS NULL OR (a.attempts < 3 AND a.retry_at <= now()))
    ORDER BY b.seq LIMIT 2`, [matchId, cycleId, viewerOnly]);
  if (!rows.length) return [];
  const first = rows[0];
  if (rows.length === 1 && !first.due && !first.ball.inningsCompleted) return [];
  return rows.filter(row => row.ball.innings === first.ball.innings)
    .map(({ ball, batter, bowler, recent, committed }) => ({ ...ball, batter, bowler, recent, committed }));
}

export async function save(client, ball, text, source, model) {
  const { matchId, cycleId, seq } = ball;
  const inserted = await client.query(`
    INSERT INTO ball_commentary (match_id, seq, text, source, model)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT (match_id, seq) DO NOTHING`, [matchId, seq, text, source, model]);
  if (!inserted.rowCount) return 0;
  const payload = { matchId, cycleId, ballSeq: seq, text, source, model };
  await client.query(`
    INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
    VALUES ($1, $2, 'commentary', $3, $4)`, [randomUUID(), matchId, `commentary:${matchId}:${seq}`, payload]);
  return 1;
}

export async function processBatch(pool, generate, scope) {
  const facts = scope.facts ?? await pending(pool, scope);
  if (!facts.length) return 0;
  const providerFacts = facts.map(commentaryFacts);
  const lines = response.parse(await generate(structuredClone(providerFacts)));
  if (lines.length !== facts.length || facts.some(ball => !lines.some(line => line.seq === ball.seq))) {
    throw new Error('Invalid commentary sequence');
  }
  const validated = new Map(lines.map(line => [
    line.seq, validateCommentary(line.text, providerFacts.find(fact => fact.seq === line.seq)),
  ]));
  return withTransaction(pool, async client => {
    let count = 0;
    for (const ball of facts) {
      count += await save(client, ball, validated.get(ball.seq), 'ai', scope.model ?? null);
    }
    return count;
  });
}

export function saveScoreUpdates(pool, facts) {
  return withTransaction(pool, async client => {
    let count = 0;
    for (const ball of facts) {
      count += await save(client, ball, render(ball, 'score'), 'fallback', null);
    }
    return count;
  });
}
