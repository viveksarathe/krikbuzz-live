import { describe, expect, it, vi } from 'vitest';
import { withTransaction } from '../../apps/api/src/db/pool.js';
describe('transaction helper', () => {
  function fakePool() {
    const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() };
    return { pool: { connect: vi.fn().mockResolvedValue(client) }, client };
  }
  it('commits and releases on success', async () => {
    const { pool, client } = fakePool();
    expect(await withTransaction(pool, async c => { await c.query('SELECT 1'); return 42; })).toBe(42);
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'SELECT 1', 'COMMIT']);
    expect(client.release).toHaveBeenCalledWith(false);
  });
  it('rolls back and releases on error', async () => {
    const { pool, client } = fakePool();
    await expect(withTransaction(pool, async () => { throw new Error('fault'); })).rejects.toThrow('fault');
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'ROLLBACK']);
    expect(client.release).toHaveBeenCalledWith(false);
  });
});
