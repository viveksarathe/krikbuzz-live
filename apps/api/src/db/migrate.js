import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../config.js';
import { createPool } from './pool.js';

const directory = fileURLToPath(new URL('../../../../database/migrations/', import.meta.url));
const pool = createPool(readConfig());
let client;

try {
  client = await pool.connect();
  // Dedicated session advisory lock keeps two migration processes from overlapping.
  await client.query('SELECT pg_advisory_lock($1)', [6192026]);
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const filenames = (await readdir(directory)).filter(name => /^\d+_.+\.sql$/.test(name)).sort();
  const applied = new Map((await client.query('SELECT filename, checksum FROM schema_migrations')).rows.map(row => [row.filename, row.checksum]));
  for (const name of applied.keys()) {
    if (!filenames.includes(name)) throw new Error('Applied migration missing locally: ' + name);
  }
  for (const filename of filenames) {
    const sql = await readFile(directory + filename, 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(filename)) {
      if (applied.get(filename) !== checksum) throw new Error('Applied migration modified: ' + filename);
      continue;
    }
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum]);
      await client.query('COMMIT');
      console.log('Applied ' + filename);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
  console.log('Migration check complete (' + filenames.length + ' files)');
} catch (error) {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
} finally {
  if (client) client.release(true); // closing the session also releases the advisory lock
  await pool.end();
}
