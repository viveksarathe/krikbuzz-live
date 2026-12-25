import { Router } from 'express';

export function createSummaryRouter(pool) {
  const router = Router();
  router.get('/:id/summaries', async (req, res) => {
    const { rows } = await pool.query(`
      SELECT s.cycle_id AS "cycleId", c.cycle_no AS "cycleNo", s.innings, s.final_seq AS "finalSeq",
        s.highlights, s.source
      FROM matches m LEFT JOIN match_cycles current_cycle ON current_cycle.id = m.current_cycle_id
      LEFT JOIN match_cycles c ON c.match_id = m.id AND c.cycle_no BETWEEN current_cycle.cycle_no - 1 AND current_cycle.cycle_no
      LEFT JOIN innings_summaries s ON s.cycle_id = c.id
      WHERE m.id = $1 ORDER BY c.cycle_no DESC, s.innings DESC`, [req.params.id]);
    res.set('Cache-Control', 'no-store');
    if (!rows.length) return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found' } });
    return res.json({ summaries: rows.filter(row => row.cycleId).map(row =>
      ({ ...row, cycleNo: Number(row.cycleNo), finalSeq: Number(row.finalSeq) })) });
  });
  return router;
}
