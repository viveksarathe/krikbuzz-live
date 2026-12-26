import { randomUUID } from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { answerPlan } from '../ask/answers.js';

export const summaryRequestType = 'innings_summary_requested';

export async function enqueueSummary(client, { matchId, cycleId, innings, seq }) {
  await client.query(`
    INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
    VALUES ($1, $2, $3, $4, $5)`, [randomUUID(), matchId, summaryRequestType,
    `innings-summary-request:${cycleId}:${innings}`, { matchId, cycleId, innings, finalSeq: seq }]);
}

export function highlightCandidates(balls, { players }) {
  const { score, innings, seq } = balls.at(-1);
  const runs = score.runs === 1 ? '1 run' : `${score.runs} runs`;
  const wickets = score.wickets === 1 ? '1 wicket' : `${score.wickets} wickets`;
  const candidates = [
    { id: 'total', text: `${runs} scored.`, sourceSeqs: [seq] },
    { id: 'wickets', text: `${wickets} lost.`, sourceSeqs: [seq] },
    { id: 'overs', text: `${score.overs} overs completed.`, sourceSeqs: [seq] },
  ];
  for (const [id, metric, groupBy] of [
    ['top-batter', 'batter_runs', 'batter'],
    ['top-bowler', 'bowler_wickets', 'bowler'],
    ['biggest-over', 'over_runs', 'over'],
  ]) {
    const result = answerPlan({ tool: 'queryMatchStats', metric, groupBy, filters: { innings },
      limit: 1, sort: 'desc' }, { innings, asOfSeq: seq, players }, balls);
    if (result.evidence[0]?.value > 0) {
      const sourceSeqs = [...new Set(result.evidence.flatMap(item => item.sourceSeqs))].sort((a, b) => a - b);
      candidates.push({ id, text: result.answer, sourceSeqs });
    }
  }
  return candidates;
}

export function selectHighlights(candidates, ids) {
  if (!Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3) throw new Error('Invalid summary selection');
  return ids.map(id => {
    const candidate = candidates.find(item => item.id === id);
    if (!candidate) throw new Error('Unknown summary candidate');
    return candidate;
  });
}

export async function processSummary(pool, select, scope, attempts, model, { deterministic = false } = {}) {
  const { matchId, cycleId, innings, finalSeq } = scope;
  const { rows } = await pool.query(`
    SELECT b.event_payload
    FROM innings i JOIN match_cycles c ON c.id = i.cycle_id
    JOIN balls b ON b.cycle_id = i.cycle_id AND b.innings = i.number
    WHERE c.match_id = $1 AND i.cycle_id = $2 AND i.number = $3
      AND i.status = 'completed' AND i.final_seq = $4 AND b.seq BETWEEN i.first_seq AND i.final_seq
      AND NOT EXISTS (SELECT 1 FROM innings_summaries s WHERE s.cycle_id = i.cycle_id AND s.innings = i.number)
    ORDER BY b.seq`, [matchId, cycleId, innings, finalSeq]);
  if (!rows.length) return;
  const balls = rows.map(row => row.event_payload);
  if (balls.at(-1).seq !== finalSeq || !balls.at(-1).inningsCompleted) throw new Error('Unverified innings closure');
  const { rows: players } = await pool.query(`
    SELECT p.id, p.name FROM players p JOIN matches m ON p.team_id IN (m.home_team_id, m.away_team_id)
    WHERE m.id = $1`, [matchId]);
  const candidates = highlightCandidates(balls, { players });
  let source = 'fallback';
  let highlights = candidates.slice(0, 3);
  try {
    const options = candidates.map(({ id, text }) => ({ id, text }));
    if (!deterministic) {
      highlights = selectHighlights(candidates, await select(options));
      source = 'ai';
    }
  } catch (error) {
    if (attempts < 2 && ![401, 403].includes(error.status)) throw error;
  }
  await withTransaction(pool, async client => {
    const row = await client.query(`
      INSERT INTO innings_summaries (cycle_id, innings, final_seq, highlights, source, model)
      VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (cycle_id, innings) DO NOTHING`,
    [cycleId, innings, finalSeq, JSON.stringify(highlights), source, source === 'ai' ? model : null]);
    if (!row.rowCount) return;
    await client.query(`
      INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
      VALUES ($1, $2, 'innings_summary', $3, $4)`,
    [randomUUID(), matchId, `innings-summary:${cycleId}:${innings}`, scope]);
  });
}
