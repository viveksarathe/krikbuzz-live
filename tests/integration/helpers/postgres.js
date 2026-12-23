import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createPool } from '../../../apps/api/src/db/pool.js';

export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

export async function createTestSchema() {
  const rawUrl = process.env.TEST_DATABASE_URL;
  if (!rawUrl) throw new Error('Set TEST_DATABASE_URL to a separate krikbuzz_test database');

  const url = new URL(rawUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.pathname !== '/krikbuzz_test') {
    throw new Error('TEST_DATABASE_URL must point to the dedicated krikbuzz_test database');
  }
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  url.searchParams.set('options', `-c search_path=${schema}`);
  const databaseUrl = url.toString();
  const pool = createPool({ DATABASE_URL: databaseUrl });

  try {
    const { rows: [database] } = await pool.query('SELECT current_database() AS name');
    if (database.name !== 'krikbuzz_test') throw new Error('Connected to the wrong test database');
    await pool.query(`CREATE SCHEMA ${schema}`);
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    pool,
    runScript: (filename, cwd = repoRoot, env = {}) => runScript(filename, cwd, databaseUrl, env),
    async close() {
      try {
        await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await pool.end();
      }
    },
  };
}

function runScript(filename, cwd, databaseUrl, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [filename], {
      cwd,
      env: { ...process.env, ...env, DATABASE_URL: databaseUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 8000,
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, output }));
  });
}
