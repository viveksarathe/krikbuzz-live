import { randomUUID } from 'node:crypto';

export async function lockPlayingState(client, cycleId) {
  const { rows: [innings] } = await client.query(`
    SELECT i.*, c.target FROM match_cycles c
    JOIN innings i ON i.cycle_id = c.id AND i.number = c.current_innings
    WHERE c.id = $1 AND c.status = 'live' AND i.status = 'live' FOR UPDATE OF c, i`, [cycleId]);
  if (!innings) throw new Error('No live innings for active cycle');
  const { rows: [over] } = await client.query(`
    SELECT * FROM overs WHERE cycle_id = $1 AND innings = $2 AND over_no = $3 FOR UPDATE`,
  [cycleId, innings.number, Math.floor(innings.legal_balls / 6) + 1]);
  if (!over) throw new Error('Missing active over');

  // A new over can be empty. Free hits belong to the innings history.
  const { rows: [previous] } = await client.query(`
    SELECT over_no, delivery_in_over, event_payload FROM balls
    WHERE cycle_id = $1 AND innings = $2 ORDER BY seq DESC LIMIT 1`, [cycleId, innings.number]);
  if (previous && typeof previous.event_payload.freeHitPending !== 'boolean') {
    throw new Error('Missing or invalid persisted freeHitPending');
  }
  return { innings, over, previous };
}

export async function insertBall(client, event) {
  const b = event;
  await client.query(`
    INSERT INTO balls (match_id, seq, cycle_id, innings, over_no, delivery_in_over,
      legal_ball_no, batter_id, non_striker_id, bowler_id, bat_runs, extra_runs, extra_type,
      is_legal, is_wicket, dismissed_batter_id, dismissal_type, total_runs, event_payload, committed_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
  [b.matchId, b.seq, b.cycleId, b.innings, b.over, b.deliveryInOver, b.legalBallInOver,
    b.batterId, b.nonStrikerId, b.bowlerId, b.batRuns, b.extraRuns, b.extraType, b.isLegal,
    b.isWicket, b.dismissedBatterId, b.dismissalType, b.totalRuns, b, b.committedAt]);
}

export async function saveInnings(client, cycleId, seq, innings) {
  await client.query(`
    UPDATE innings SET runs = $3, extras = $4, wickets = $5, legal_balls = $6, striker_id = $7,
      non_striker_id = $8, bowler_id = $9, next_batter_index = $10, status = $11,
      first_seq = COALESCE(first_seq, $12), final_seq = CASE WHEN $11 = 'completed' THEN $12::bigint END
    WHERE cycle_id = $1 AND number = $2`,
  [cycleId, innings.number, innings.runs, innings.extras, innings.wickets, innings.legalBalls,
    innings.strikerId, innings.nonStrikerId, innings.bowlerId, innings.nextBatterIndex, innings.status, seq]);
}

export async function saveOver(client, cycleId, innings, seq, over) {
  await client.query(`
    UPDATE overs SET runs = $4, legal_balls = $5, status = $6,
      first_seq = COALESCE(first_seq, $7), locked_at = COALESCE(locked_at, clock_timestamp()),
      final_seq = CASE WHEN $6 IN ('completed', 'cancelled') THEN $7::bigint END
    WHERE cycle_id = $1 AND innings = $2 AND over_no = $3`,
  [cycleId, innings, over.number, over.runs, over.legalBalls, over.status, seq]);
}

export async function applyStats(client, cycleId, innings, [batter, bowler]) {
  const batting = await client.query(`
    UPDATE player_stats SET bat_runs = bat_runs + $4, balls_faced = balls_faced + $5,
      fours = fours + $6, sixes = sixes + $7, is_out = $8
    WHERE cycle_id = $1 AND innings = $2 AND player_id = $3 AND NOT is_out`,
  [cycleId, innings, batter.playerId, batter.batRuns, batter.ballsFaced, batter.fours, batter.sixes, batter.isOut ?? false]);
  const bowling = await client.query(`
    UPDATE player_stats SET bowling_legal_balls = bowling_legal_balls + $4, runs_conceded = runs_conceded + $5,
      dots = dots + $6, wickets = wickets + $7
    WHERE cycle_id = $1 AND innings = $2 AND player_id = $3 AND bowling_legal_balls + $4 <= 24`,
  [cycleId, innings, bowler.playerId, bowler.bowlingLegalBalls, bowler.runsConceded, bowler.dots, bowler.wickets]);
  if (batting.rowCount !== 1 || bowling.rowCount !== 1) throw new Error('Missing or ineligible player stats');
}

export async function startChase(client, cycleId, target, openers, bowlerId) {
  await client.query(`
    UPDATE match_cycles SET current_innings = 2, target = $2 WHERE id = $1`, [cycleId, target]);
  const result = await client.query(`
    UPDATE innings SET status = 'live', striker_id = $2, non_striker_id = $3,
      bowler_id = $4, next_batter_index = 2
    WHERE cycle_id = $1 AND number = 2 AND status = 'scheduled'`, [cycleId, openers[0], openers[1], bowlerId]);
  if (result.rowCount !== 1) throw new Error('Missing scheduled chase');
}

export async function finishCycle(client, cycleId, seq, winnerTeamId) {
  await client.query(`
    UPDATE match_cycles SET status = 'completed', last_seq = $2, winner_team_id = $3, ended_at = clock_timestamp()
    WHERE id = $1`, [cycleId, seq, winnerTeamId]);
}

export async function advanceCursor(client, event) {
  await client.query(`
    UPDATE matches SET last_seq = $2, status = $3, updated_at = clock_timestamp() WHERE id = $1`,
  [event.matchId, event.seq, event.cycleCompleted ? 'finished' : 'live']);
}

export async function enqueueBall(client, event) {
  await client.query(`
    INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
    VALUES ($1, $2, 'ball', $3, $4)`,
  [randomUUID(), event.matchId, `ball:${event.matchId}:${event.seq}`, event]);
}
