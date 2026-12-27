export async function lockMatch(client, matchId) {
  const { rows: [match] } = await client.query(`
    SELECT id, home_team_id, away_team_id, current_cycle_id, last_seq, status
    FROM matches WHERE id = $1 FOR UPDATE`, [matchId]);
  return match;
}

export async function findActiveCycles(client, matchId) {
  const { rows } = await client.query(`
    SELECT id, cycle_no FROM match_cycles
    WHERE match_id = $1 AND status IN ('scheduled', 'live') LIMIT 2`, [matchId]);
  return rows;
}

export async function listSquadPlayers(client, teamIds) {
  const { rows } = await client.query(`
    SELECT id, name, team_id, role FROM players WHERE team_id = ANY($1::uuid[]) ORDER BY id`, [teamIds]);
  return rows;
}

export async function insertCycle(client, { cycleId, matchId, firstSeq }) {
  const { rows: [cycle] } = await client.query(`
    INSERT INTO match_cycles (id, match_id, cycle_no, status, current_innings, first_seq, started_at)
    SELECT $1, $2, COALESCE(MAX(cycle_no), 0) + 1, 'live', 1, $3, now()
    FROM match_cycles WHERE match_id = $2
    RETURNING id, cycle_no`, [cycleId, matchId, firstSeq]);
  return cycle;
}

export async function insertInnings(client, { cycleId, homeTeamId, awayTeamId, strikerId, nonStrikerId, bowlerId }) {
  await client.query(`
    INSERT INTO innings (cycle_id, number, batting_team_id, bowling_team_id,
      striker_id, non_striker_id, bowler_id, next_batter_index, status)
    VALUES ($1, 1, $2, $3, $4, $5, $6, 2, 'live'),
           ($1, 2, $3, $2, NULL, NULL, NULL, 0, 'scheduled')`,
  [cycleId, homeTeamId, awayTeamId, strikerId, nonStrikerId, bowlerId]);
}

export async function insertPlayerStats(client, cycleId, playerIds) {
  await client.query(`
    INSERT INTO player_stats (cycle_id, innings, player_id)
    SELECT innings.cycle_id, innings.number, squad.player_id
    FROM innings CROSS JOIN unnest($2::uuid[]) AS squad(player_id)
    WHERE innings.cycle_id = $1`, [cycleId, playerIds]);
}

export async function insertOpeningOver(client, cycleId, innings = 1, overNo = 1) {
  await client.query(`
    INSERT INTO overs (cycle_id, innings, over_no, status, opens_at)
    VALUES ($1, $2, $3, 'open', clock_timestamp())
    ON CONFLICT (cycle_id, innings, over_no) DO NOTHING`, [cycleId, innings, overNo]);
}

export async function activateMatch(client, matchId, cycleId) {
  await client.query(`
    UPDATE matches SET current_cycle_id = $2, status = 'live', updated_at = now()
    WHERE id = $1`, [matchId, cycleId]);
}
