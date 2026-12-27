const scoreQuestion = /^(?:(?:what is|whats|what s|show|show me|tell me) )?(?:the )?(?:(?:current|live|latest|match) )?score(?: right now| now)?$/;
const leaders = [
  [/^(?:the )?top (?:run )?scorer$|^who (?:is (?:the )?top (?:run )?scorer|has (?:scored )?the most runs|scored the most runs)$/, 'batter_runs', 'batter'],
  [/^(?:the )?top wicket taker$|^who (?:has (?:taken )?the most wickets|took the most wickets)$/, 'bowler_wickets', 'bowler'],
];

function normalize(text) {
  return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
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
  if (scoreQuestion.test(core)) return { tool: 'getMatchState', ...filters };

  const leader = leaders.find(([pattern]) => pattern.test(core));
  if (leader) return stats(leader[1], leader[2], filters, innings ? undefined : 'match');

  if (/^(?:(?:what is|whats|show me) )?(?:the )?(?:current )?run rate$/.test(core)) {
    return stats('run_rate', 'none', filters);
  }

  const over = /^(?:how many )?runs (?:were scored )?in over (\d{1,2})$/.exec(core);
  if (over && Number(over[1]) >= 1 && Number(over[1]) <= 20) {
    return stats('total_runs', 'none', { ...filters, overFrom: Number(over[1]), overTo: Number(over[1]) });
  }

  const player = /^how many (runs|wickets) (?:has|did) (.+) (?:scored?|taken?|made|make)$/.exec(core);
  if (player) {
    const matches = players.filter(item => normalize(item.name) === player[2]);
    if (matches.length === 1) return stats(
      player[1] === 'runs' ? 'batter_runs' : 'bowler_wickets',
      'none', { ...filters, playerId: matches[0].id }, innings ? undefined : 'match',
    );
  }
  return null;
}
