import { loginSchema } from '@krikbuzz/shared/auth';
import { readConfig } from '../../apps/api/src/config.js';
import { createPool } from '../../apps/api/src/db/pool.js';
import { hashPassword } from '../../apps/api/src/modules/auth/password.js';
import { insertUser } from '../../apps/api/src/modules/auth/repository.js';

async function provisionAdmin() {
  const credentials = loginSchema.safeParse({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  if (!credentials.success) {
    console.error('Admin provisioning requires valid ADMIN_EMAIL and ADMIN_PASSWORD');
    return 1;
  }

  let pool;
  try {
    pool = createPool(readConfig());
    const { email, password } = credentials.data;
    const passwordHash = await hashPassword(password);
    const user = await insertUser(pool, { email, name: 'Admin', passwordHash, role: 'admin' });
    if (user) {
      console.log('Admin account created');
      return 0;
    }

    const { rows: [existing] } = await pool.query('SELECT role FROM users WHERE email = $1', [email]);
    if (existing?.role === 'admin') {
      console.log('Admin account already exists. Existing credentials preserved.');
      return 0;
    }
    console.error(existing ? 'Admin provisioning refused: email belongs to a fan' : 'Admin account changed. Retry provisioning.');
    return 1;
  } catch {
    console.error('Admin provisioning failed. Check database configuration and migrations.');
    return 1;
  } finally {
    await pool?.end();
  }
}

process.exitCode = await provisionAdmin();
