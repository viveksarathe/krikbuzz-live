import { Router } from 'express';
import { z } from 'zod';

const cursor = z.string().regex(/^[0-9]+$/).transform(Number).pipe(z.int().nonnegative());

export function createCommentaryRouter(pool) {
  const router = Router();
  router.get('/:id/commentary', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const since = cursor.safeParse(req.query.since ?? '0');
    if (!since.success) return res.status(400).json({ error: { code: 'INVALID_SINCE', message: 'Invalid cursor' } });
    const { rows } = await pool.query(`
      SELECT b.cycle_id AS "cycleId", c.match_id AS "matchId", c.seq AS "ballSeq", c.text, c.source, c.model
      FROM ball_commentary c JOIN balls b ON b.match_id = c.match_id AND b.seq = c.seq
      WHERE c.match_id = $1 AND c.seq > $2 ORDER BY c.seq LIMIT 251`, [req.params.id, since.data]);
    const commentary = rows.slice(0, 250).map(row => ({ ...row, ballSeq: Number(row.ballSeq) }));
    if (!commentary.length) {
      const match = await pool.query('SELECT id FROM matches WHERE id = $1', [req.params.id]);
      if (!match.rowCount) return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found' } });
    }
    return res.json({ commentary, ...(rows.length > 250 && { nextSince: commentary.at(-1).ballSeq }) });
  });
  return router;
}
