import { z } from 'zod';

const innings = z.int().min(1).max(2);
const over = z.int().min(1).max(20);
const stats = z.strictObject({
  tool: z.literal('queryMatchStats'),
  metric: z.enum([
    'batter_runs', 'balls_faced', 'fours', 'sixes', 'strike_rate',
    'bowler_wickets', 'bowler_runs_conceded', 'bowler_legal_balls', 'economy',
    'total_fours', 'total_sixes', 'over_runs', 'extras', 'total_runs', 'wickets', 'run_rate',
  ]),
  scope: z.literal('match').optional(),
  minBallsFaced: z.literal(1).optional(),
  groupBy: z.enum(['batter', 'bowler', 'over', 'innings', 'none']),
  filters: z.strictObject({
    lastOvers: over.optional(), innings: innings.optional(), overFrom: over.optional(), overTo: over.optional(),
    playerId: z.uuid().toLowerCase().optional(),
  }),
  sort: z.enum(['asc', 'desc']),
  limit: z.int().min(1).max(10),
});

export function roleFor(metric) {
  if (['batter_runs', 'balls_faced', 'fours', 'sixes', 'strike_rate'].includes(metric)) return 'batter';
  if (['bowler_wickets', 'bowler_runs_conceded', 'bowler_legal_balls', 'economy'].includes(metric)) return 'bowler';
  return null;
}

export const planSchema = z.discriminatedUnion('tool', [
  z.strictObject({ tool: z.literal('getMatchState'), chase: z.boolean().optional(), innings: innings.optional() }),
  stats,
  z.strictObject({
    tool: z.literal('getDeliveries'), innings: innings.optional(), over: over.optional(),
    fromSeq: z.int().positive().optional(), toSeq: z.int().positive().optional(),
    limit: z.int().min(1).max(20),
  }),
  z.strictObject({ tool: z.literal('unsupported'), reason: z.string().min(1).max(200) }),
]).refine(plan => {
  if (plan.tool === 'getDeliveries') return (plan.fromSeq ?? 1) <= (plan.toSeq ?? Infinity);
  if (plan.tool !== 'queryMatchStats') return true;
  const { overFrom, overTo, playerId, lastOvers } = plan.filters;
  if (['total_fours', 'total_sixes'].includes(plan.metric) && plan.groupBy !== 'none') return false;
  if (lastOvers && (overFrom || overTo || plan.scope || plan.groupBy === 'innings')) return false;
  if ((overFrom ?? 1) > (overTo ?? 20)) return false;
  const role = roleFor(plan.metric);
  if (plan.minBallsFaced && (plan.metric !== 'batter_runs' || plan.groupBy !== 'batter' || plan.sort !== 'asc')) return false;
  if (plan.scope && ((!role && plan.groupBy !== 'none') || plan.filters.innings || overFrom || overTo)) return false;
  if (role) return plan.groupBy === role || (plan.groupBy === 'none' && Boolean(playerId));
  return !playerId && ['over', 'innings', 'none'].includes(plan.groupBy);
});
