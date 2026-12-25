// One statement gives each score the same committed checkpoint as its cursor.
export async function readMatches(pool, matchId = null) {
  const { rows } = await pool.query(`
    SELECT m.id, m.status, m.current_cycle_id AS "cycleId", m.last_seq AS "lastSeq",
      h.id AS home_id, h.name AS home_name, h.short_name AS home_short,
      a.id AS away_id, a.name AS away_name, a.short_name AS away_short,
      c.current_innings AS innings, c.winner_team_id AS "winnerTeamId",
      i.batting_team_id AS "battingTeamId", i.runs, i.wickets, i.extras,
      i.legal_balls, c.target, i.striker_id AS "strikerId",
      i.non_striker_id AS "nonStrikerId", i.bowler_id AS "bowlerId",
      (SELECT over_no FROM overs o WHERE o.cycle_id = c.id AND o.innings = i.number
        AND o.status = 'open' ORDER BY over_no LIMIT 1) AS "predictionOver"
    FROM matches m
    JOIN teams h ON h.id = m.home_team_id
    JOIN teams a ON a.id = m.away_team_id
    LEFT JOIN match_cycles c ON c.id = m.current_cycle_id
    LEFT JOIN innings i ON i.cycle_id = c.id AND i.number = c.current_innings
    WHERE ($1::text IS NULL OR m.id = $1) ORDER BY m.id`, [matchId]);
  return rows.map(toSnapshot);
}

function toSnapshot(row) {
  const { id, status, cycleId, innings, winnerTeamId, battingTeamId, strikerId, nonStrikerId, bowlerId,
    runs, wickets, extras, target, legal_balls: legalBalls } = row;
  const lastSeq = Number(row.lastSeq);
  if (!Number.isSafeInteger(lastSeq)) throw new RangeError('Unsafe match sequence');
  const teams = [
    { id: row.home_id, name: row.home_name, shortName: row.home_short },
    { id: row.away_id, name: row.away_name, shortName: row.away_short },
  ];
  const score = innings === null ? null : {
    runs, wickets, extras, target, legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? runs * 6 / legalBalls : 0,
    requiredRate: target && status === 'live' && legalBalls < 120 ? 6 * (target - runs) / (120 - legalBalls) : null,
  };
  return { id, status, teams, cycleId, lastSeq, innings, battingTeamId, strikerId, nonStrikerId,
    bowlerId, winnerTeamId, score, predictionOver: row.predictionOver ?? null };
}

export async function readBalls(pool, matchId, since, through, limit = 250) {
  const { rows } = await pool.query(`
    SELECT event_payload FROM balls
    WHERE match_id = $1 AND seq > $2 AND seq <= $3 ORDER BY seq LIMIT $4`,
  [matchId, since, through, limit]);
  return rows.map(row => row.event_payload);
}

export async function readScorecard(pool, matchId) {
  const { rows } = await pool.query(`
    SELECT m.current_cycle_id AS "cycleId", m.last_seq AS "lastSeq", i.number, i.batting_team_id AS "battingTeamId",
      i.bowling_team_id AS "bowlingTeamId", p.id, p.name, p.team_id AS "teamId",
      s.bat_runs AS "batRuns", s.balls_faced AS "ballsFaced", s.fours, s.sixes, s.is_out AS "isOut",
      s.wickets, s.runs_conceded AS "runsConceded", s.bowling_legal_balls AS "bowlingLegalBalls", s.dots
    FROM matches m
    LEFT JOIN innings i ON i.cycle_id = m.current_cycle_id AND i.status <> 'scheduled'
    LEFT JOIN player_stats s ON s.cycle_id = i.cycle_id AND s.innings = i.number
    LEFT JOIN players p ON p.id = s.player_id
    WHERE m.id = $1 ORDER BY i.number, p.id`, [matchId]);
  if (!rows.length) return null;
  const innings = [];
  for (const { number, battingTeamId, bowlingTeamId, ...player } of rows) {
    if (!number) continue;
    if (innings.at(-1)?.number !== number) {
      innings.push({ number, battingTeamId, bowlingTeamId, players: [] });
    }
    if (player.id) {
      delete player.cycleId;
      delete player.lastSeq;
      innings.at(-1).players.push(player);
    }
  }
  return { cycleId: rows[0].cycleId, lastSeq: Number(rows[0].lastSeq), innings };
}
