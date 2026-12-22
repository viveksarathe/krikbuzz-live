import pg from 'pg';

export function createPool({ DATABASE_URL, DB_POOL_MAX = 5 }) {
  if (!DATABASE_URL) throw new Error('DATABASE_URL is required for database access');
  const pool = new pg.Pool({
    connectionString: DATABASE_URL,
    max: DB_POOL_MAX,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    query_timeout: 3000,
  });
  // pg can emit errors on idle connections after a network interruption.
  pool.on('error', () => console.error('Idle PostgreSQL connection failed'));
  return pool;
}

export async function withTransaction(pool, work) {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { destroy = true; }
    throw error;
  } finally {
    client.release(destroy);
  }
}
