import { roleFor } from './plan.js';

const labels = {
  batter_runs: 'runs', balls_faced: 'balls faced', fours: 'fours', sixes: 'sixes',
  bowler_wickets: 'wickets', bowler_runs_conceded: 'runs conceded', bowler_legal_balls: 'legal balls',
  total_fours: 'fours', total_sixes: 'sixes', over_runs: 'runs', extras: 'extras', total_runs: 'runs', wickets: 'wickets',
  run_rate: 'run rate', strike_rate: 'strike rate', economy: 'economy',
};

function unsupported(answer = "I don't have enough recorded match data to answer that.") {
  return { status: 'unsupported', answer, evidence: [] };
}

function answered(answer, evidence) {
  return { status: 'answered', answer, evidence };
}

function valueFor(metric, balls) {
  const sum = fn => balls.reduce((total, ball) => total + Number(fn(ball)), 0);
  const runs = sum(ball => ball.batRuns);
  const total = sum(ball => ball.totalRuns);
  const legal = sum(ball => ball.isLegal);
  const faced = sum(ball => ball.isLegal || (ball.extraType === 'no_ball' && ball.batRuns > 0));
  const conceded = runs + sum(ball => ['wide', 'no_ball'].includes(ball.extraType) ? ball.extraRuns : 0);
  const rate = (amount, count) => count ? Math.round(100 * amount / count) / 100 : 0;
  const values = {
    batter_runs: runs, balls_faced: faced, fours: sum(ball => ball.boundary === 4 && ball.batRuns === 4),
    sixes: sum(ball => ball.boundary === 6 && ball.batRuns === 6), bowler_wickets: sum(ball => ball.isWicket),
    bowler_runs_conceded: conceded, bowler_legal_balls: legal, over_runs: total,
    extras: sum(ball => ball.extraRuns), total_runs: total, wickets: sum(ball => ball.isWicket),
    run_rate: rate(6 * total, legal), strike_rate: rate(100 * runs, faced), economy: rate(6 * conceded, legal),
  };
  if (metric === 'total_fours') return values.fours;
  if (metric === 'total_sixes') return values.sixes;
  return values[metric];
}

function stats(plan, context, balls) {
  const { metric, groupBy, filters, limit, sort } = plan;
  const innings = filters.innings ?? context.innings;
  const acrossInnings = plan.scope === 'match' || (groupBy === 'innings' && !filters.innings);
  const combined = plan.scope === 'match' && groupBy === 'none' && !roleFor(metric);
  const { overFrom = 1, overTo, playerId } = filters;
  const latest = Math.max(...balls.map(ball => ball.over));
  if (overTo > latest || overFrom > latest) return unsupported(
    'That range is unavailable. Innings ' + innings + ' has reached over ' + latest + '.',
  );
  const partial = overTo && !balls.some(ball => ball.over === overTo && ball.overCompleted);
  const note = partial ? ' Over ' + overTo + ' is incomplete. Only recorded deliveries are counted.' : '';
  const role = roleFor(metric);
  const names = new Map(context.players.map(player => [player.id, player.name]));
  const groups = new Map();
  for (const ball of balls) {
    if (ball.over < overFrom || ball.over > (overTo ?? latest)) continue;
    const id = role === 'batter' ? ball.batterId : ball.bowlerId;
    if (playerId && playerId !== id) continue;
    const key = combined ? 'match' : role ? id : groupBy === 'over' ? ball.over : ball.innings;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(ball);
  }
  const rows = [...groups]
    .filter(([, entries]) => {
      if (metric === 'strike_rate') return valueFor('balls_faced', entries) > 0;
      if (metric === 'economy' || metric === 'run_rate') return entries.some(ball => ball.isLegal);
      return true;
    })
    .filter(([, entries]) => !plan.minBallsFaced || valueFor('balls_faced', entries) >= plan.minBallsFaced)
    .map(([key, entries]) => ({
      metric, ...(combined ? { scope: 'match' } : {
        innings: entries[0].innings, overFrom, overTo: acrossInnings ? entries.at(-1).over : overTo ?? latest,
      }),
      ...(role ? { playerId: key, name: names.get(key) } : {}),
      ...(groupBy === 'over' ? { over: key } : {}),
      value: valueFor(metric, entries), sourceSeqs: entries.map(ball => ball.seq),
    }));
  if (!rows.length || rows.some(row => role && !row.name)) return unsupported();
  rows.sort((a, b) => (sort === 'asc' ? a.value - b.value : b.value - a.value)
    || (a.over ?? 0) - (b.over ?? 0) || (a.playerId ?? '').localeCompare(b.playerId ?? ''));
  const cutoff = rows[Math.min(limit, rows.length) - 1].value;
  const selected = rows.filter((row, index) => index < limit || row.value === cutoff);
  const evidence = selected.slice(0, 10);
  const breakdown = evidence.map(row => {
    const subject = combined ? 'Match total' : row.name ?? (row.over ? 'Over ' + row.over : acrossInnings ? `Innings ${row.innings}, overs ${row.overFrom}–${row.overTo}` : 'Total');
    return { label: subject, value: formatValue(metric, row.value) };
  });
  const summary = breakdown.map(row => row.label + ' — ' + row.value).join(', ');
  const truncated = selected.length > evidence.length ? ' More entries share the last listed value.' : '';
  const end = overTo ?? latest;
  const range = overFrom === end ? 'over ' + end : 'overs ' + overFrom + '–' + end;
  const scope = acrossInnings ? 'Match so far' : `Innings ${innings}, ${range}`;
  const qualification = plan.minBallsFaced ? ' Fewest runs among batters who faced at least one ball.' : '';
  return {
    ...answered(`${summary}. ${scope}.${note}${qualification}${truncated}`, evidence),
    ...(breakdown.length > 1 && { breakdown, heading: scope + '.' + note + qualification + truncated }),
  };
}

function windowStats(plan, context, balls) {
  const { lastOvers } = plan.filters;
  const completed = balls.filter(ball => ball.overCompleted).slice(-lastOvers);
  if (!completed.length) return unsupported('No over has finished in this innings yet. Try asking for the current score.');
  const overFrom = completed[0].over;
  const overTo = completed.at(-1).over;
  const available = completed.length < lastOvers ? ` Only ${completed.length} completed so far.` : '';
  const scoped = { ...plan, filters: { ...plan.filters, overFrom, overTo } };
  if (plan.groupBy !== 'none' || roleFor(plan.metric)) {
    const result = stats(scoped, context, balls);
    if (result.status === 'answered') {
      result.answer += available;
      if (result.heading) result.heading += available;
    }
    return result;
  }
  const entries = balls.filter(ball => ball.over >= overFrom && ball.over <= overTo);
  const evidence = completed.map(({ innings, over }) => {
    const group = entries.filter(ball => ball.over === over);
    return { metric: plan.metric, innings, over, value: valueFor(plan.metric, group),
      sourceSeqs: group.map(ball => ball.seq) };
  });
  const range = overFrom === overTo ? 'over ' + overFrom : 'overs ' + overFrom + '–' + overTo;
  const total = formatValue(plan.metric, valueFor(plan.metric, entries));
  return {
    ...answered(`${total} in ${range} of innings ${entries[0].innings}.${available}`, evidence),
    breakdown: evidence.map(({ over, value }) => ({ label: 'Over ' + over, value: formatValue(plan.metric, value) })),
  };
}

function formatValue(metric, value) {
  if (['run_rate', 'economy', 'strike_rate'].includes(metric)) return labels[metric] + ' ' + value.toFixed(2);
  const unit = value === 1 ? labels[metric].replace(/^sixes$/, 'six').replace(/s( |$)/, '$1') : labels[metric];
  return value + ' ' + unit;
}

function deliveries(plan, context, balls) {
  const { fromSeq = 1, toSeq = context.asOfSeq, over, limit } = plan;
  if (toSeq > context.asOfSeq) return unsupported();
  const evidence = balls.filter(ball => ball.seq >= fromSeq && ball.seq <= toSeq && (!over || ball.over === over))
    .slice(-limit).map(ball => ({
      seq: ball.seq, innings: ball.innings, over: ball.over, batterId: ball.batterId, bowlerId: ball.bowlerId,
      totalRuns: ball.totalRuns, batRuns: ball.batRuns, extraRuns: ball.extraRuns, extraType: ball.extraType,
      isWicket: ball.isWicket, isLegal: ball.isLegal, sourceSeqs: [ball.seq],
    }));
  if (!evidence.length) return unsupported();
  return answered(evidence.map(ball => `Ball ${ball.seq} — ${ball.totalRuns} runs${ball.isWicket ? ', wicket' : ''}`).join(', '), evidence);
}

export function answerPlan(plan, context, history) {
  if (plan.tool === 'unsupported') return unsupported();
  const allInnings = plan.tool === 'getDeliveries' || plan.groupBy === 'innings' || plan.scope === 'match';
  const innings = plan.filters?.innings ?? plan.innings ?? (allInnings ? null : context.innings);
  const recorded = history.filter(ball => ball.seq <= context.asOfSeq);
  let balls = recorded.filter(ball => !innings || ball.innings === innings);
  if (!balls.length && plan.tool === 'getMatchState' && !plan.innings) balls = recorded.slice(-1);
  if (!balls.length) return unsupported();
  if (plan.filters?.lastOvers) return windowStats(plan, context, balls);
  if (plan.tool === 'queryMatchStats') return stats(plan, context, balls);
  if (plan.tool === 'getDeliveries') return deliveries(plan, context, balls);
  const last = balls.at(-1);
  const { score, winnerTeamId, cycleCompleted } = last;
  if (!score) return unsupported();
  const evidence = [{ innings: last.innings, ...score, winnerTeamId, cycleCompleted, sourceSeqs: [last.seq] }];
  if (plan.chase && !score.target) return unsupported('The target is set when the first innings ends.');
  if (score.target && !cycleCompleted && score.legalBalls < 120) {
    const needed = score.target - score.runs;
    const remaining = 120 - score.legalBalls;
    const chase = `${needed} ${needed === 1 ? 'run' : 'runs'} needed from ${remaining} ${remaining === 1 ? 'ball' : 'balls'}. Target ${score.target}. Required run rate ${(6 * needed / remaining).toFixed(2)}.`;
    if (plan.chase) return answered(chase, evidence);
    return answered(`Innings ${last.innings} is ${score.runs}/${score.wickets} after ${score.overs} overs. Run rate ${score.runRate.toFixed(2)}. ${chase}`, evidence);
  }
  const target = score.target ? ` Target ${score.target}.` : '';
  const result = cycleCompleted ? (winnerTeamId ? ' Winner ' + context.teams?.find(t => t.id === winnerTeamId)?.name + '.' : ' Tie.') : '';
  return answered(`Innings ${last.innings} is ${score.runs}/${score.wickets} after ${score.overs} overs. Run rate ${score.runRate.toFixed(2)}.${target}${result}`, evidence);
}
