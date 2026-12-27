import { roleFor } from './plan.js';

const scoreQuestion = /^(?:(?:what is|whats|what s|show|show me|tell me) )?(?:the )?(?:(?:current|live|latest|match) )?score(?: right now| now)?$/;
const leaders = [
  [/^(?:the )?top (?:run )?scorer$|^who (?:is (?:the )?top (?:run )?scorer|has (?:scored )?the most runs|scored the most runs)$/, 'batter_runs', 'batter'],
  [/^(?:the )?top wicket taker$|^who (?:has (?:taken )?the most wickets|took the most wickets)$/, 'bowler_wickets', 'bowler'],
];

function normalize(text) {
  return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function needsPerformanceMetric(question) {
  const text = normalize(question);
  const ranking = /\b(?:best|worst) (?:performing )?(?:player|batter|batsman|bowler|performer)\b/.test(text);
  const explicitMetric = /\b(?:by|based on|ranked by) (?:the )?(?:most |fewest |highest |lowest )?(?:runs|wickets|strike rate|economy)\b/.test(text);
  return ranking && !explicitMetric;
}

function stats(metric, groupBy, filters = {}, scope) {
  return { tool: 'queryMatchStats', metric, groupBy, filters, sort: 'desc', limit: 1, ...(scope && { scope }) };
}

export function planCommonQuestion(question, players) {
  const text = normalize(question);
  const explicitInnings = / (?:in|of|for) (?:the )?(first|second|1st|2nd) innings$| (?:in|of|for) innings ([12])$/.exec(text);
  const innings = explicitInnings ? Number(explicitInnings[2] ??
    (['first', '1st'].includes(explicitInnings[1]) ? 1 : 2)) : undefined;
  const core = explicitInnings ? text.slice(0, explicitInnings.index) : text;
  const filters = innings ? { innings } : {};
  if (/^(?:(?:what is|whats|show) (?:the )?)?(?:target|required run rate|runs needed|runs required|how many runs (?:are )?(?:needed|required)(?: to win)?)$/.test(core)) {
    return { tool: 'getMatchState', ...filters, chase: true };
  }
  if (scoreQuestion.test(core)) return { tool: 'getMatchState', ...filters };

  const fewestRuns = /^(?:who (?:has |did )?(?:scored? )?(?:the )?(?:fewest|least) runs|lowest (?:run )?scorer|fewest runs)(?: (?:in|of) (?:this|the) match)?$/;
  if (fewestRuns.test(core)) return {
    ...stats('batter_runs', 'batter', filters, innings ? undefined : 'match'),
    sort: 'asc', minBallsFaced: 1,
  };

  const leader = leaders.find(([pattern]) => pattern.test(core));
  if (leader) return stats(leader[1], leader[2], filters, innings ? undefined : 'match');

  if (/^(?:(?:what is|whats|show me) )?(?:the )?(?:current )?run rate$/.test(core)) {
    return stats('run_rate', 'none', filters);
  }

  const window = recentWindow(core);
  if (window) {
    const rest = core.replace(window.phrase, ' ').replace(/\s+/g, ' ').trim();
    return metricPlan(rest || 'runs', players, { ...filters, lastOvers: window.count });
  }

  const range = /\bovers? (\d+)(?: (?:to |through )?(\d+))?\b/.exec(core);
  if (range) {
    const overFrom = Number(range[1]);
    const overTo = Number(range[2] ?? range[1]);
    return metricPlan(core.replace(range[0], '').trim(), players, { ...filters, overFrom, overTo });
  }

  return metricPlan(core, players, filters);
}

const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');

export function recentWindow(question) {
  const match = /\b(?:last|past|previous|recent)(?: (\w+))? (?:completed )?overs?\b/.exec(normalize(question));
  if (!match) return null;
  const word = match[1] ?? '1';
  const count = word === 'completed' ? 1 : /^\d+$/.test(word) ? Number(word) : numbers.indexOf(word);
  return { count, phrase: match[0] };
}

// Compose the metric, subject, ranking and window. Leave unfamiliar wording
// intact for the planner instead of guessing from one keyword.
const metrics = [
  [/\bruns? conceded\b/, 'bowler_runs_conceded'],
  [/\bstrike rate\b/, 'strike_rate'],
  [/\beconomy(?: rate)?\b/, 'economy'],
  [/\brun rate\b/, 'run_rate'],
  [/\bballs? faced\b/, 'balls_faced'],
  [/\b(?:sixes|6s)\b/, 'sixes'],
  [/\b(?:fours|4s)\b/, 'fours'],
  [/\bextras?\b/, 'extras'],
  [/\bwickets?\b/, 'wickets'],
  [/\bruns?\b/, 'total_runs'],
];

function metricPlan(text, players, filters) {
  const entry = metrics.find(([pattern]) => pattern.test(text));
  if (!entry) return null;
  const [pattern, base] = entry;
  let rest = text.replace(pattern, ' ');
  const named = players.filter(p => (' ' + rest + ' ').includes(' ' + normalize(p.name) + ' '));
  if (named.length > 1) return null;
  const player = named[0];
  if (player) rest = rest.replace(normalize(player.name), ' ');
  const ranking = /\b(most|highest|lowest|fewest|least|top|bottom)(?: (\d+))?\b/.exec(rest);
  if (ranking) rest = rest.replace(ranking[0], ' ');
  if (rest.replace(/\b(?:how many|what is|whats|who|has|did|was|were|is|are|show|give|tell|me|please|total|in|during|over the|from|for|by|of|the|scored|score|hit|took|taken|take|made|make|this|match|so far)\b/g, '').trim()) return null;
  if ((player && ranking) || (!ranking && /\bwho\b/.test(text))) return null;
  const individual = player || ranking;
  const metric = !individual && ['fours', 'sixes'].includes(base) ? 'total_' + base
    : individual && base === 'total_runs' ? 'batter_runs'
    : individual && base === 'wickets' ? 'bowler_wickets' : base;
  const role = roleFor(metric);
  if ((ranking && !role) || (role && !individual) || (player && !role)) return null;
  const ascending = ranking && ['least', 'fewest', 'lowest', 'bottom'].includes(ranking[1]);
  const across = (role || /\bmatch\b/.test(text)) && !Object.keys(filters).length;
  const scope = across ? 'match' : undefined;
  return {
    ...stats(metric, ranking ? role : 'none', player ? { ...filters, playerId: player.id } : filters, scope),
    sort: ascending ? 'asc' : 'desc', limit: Number(ranking?.[2] ?? 1),
    ...(ascending && metric === 'batter_runs' && { minBallsFaced: 1 }),
  };
}

// A valid tool can still answer the wrong question. Check explicit constraints
// independently of the provider before executing its plan.
export function matchesQuestion(question, plan, players) {
  const text = normalize(question);
  const innings = /\b(first|second|1st|2nd) innings\b|\binnings ([12])\b/.exec(text);
  if (innings) {
    const requested = Number(innings[2] ?? (['first', '1st'].includes(innings[1]) ? 1 : 2));
    if ((plan.filters?.innings ?? plan.innings) !== requested) return false;
  }
  const named = players.filter(p => (' ' + text + ' ').includes(' ' + normalize(p.name) + ' '));
  if (named.length && (named.length !== 1 || named[0].id !== plan.filters?.playerId)) return false;
  const requested = metrics.find(([pattern]) => pattern.test(text))?.[1];
  if (!requested) return true;
  if (plan.tool === 'getMatchState' && /\b(?:required|needed|target|run rate)\b/.test(text)) return true;
  const compatible = {
    total_runs: ['total_runs', 'over_runs', 'batter_runs', 'bowler_runs_conceded'],
    wickets: ['wickets', 'bowler_wickets'],
    sixes: ['sixes', 'total_sixes'],
    fours: ['fours', 'total_fours'],
  };
  if (!(compatible[requested] ?? [requested]).includes(plan.metric)) return false;
  if (/\b(?:fewest|least|lowest)\b/.test(text) && plan.sort !== 'asc') return false;
  if (/\b(?:most|highest)\b/.test(text) && plan.sort !== 'desc') return false;
  if (/\btotal\b/.test(text) && !/\b(?:each|per|breakdown|most|highest|lowest|fewest)\b/.test(text)
    && plan.groupBy !== 'none') return false;
  return true;
}
