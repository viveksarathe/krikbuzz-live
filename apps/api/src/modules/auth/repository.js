import { randomUUID } from 'node:crypto';

export async function insertUser(db, { email, name, passwordHash, role }) {
  const { rows: [user] } = await db.query(`
    INSERT INTO users (id, email, name, password_hash, role)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT ON CONSTRAINT users_email_key DO NOTHING
    RETURNING id, email, name, role`,
  [randomUUID(), email, name, passwordHash, role]);
  return user;
}

export async function findCredentialsByEmail(db, email) {
  const { rows: [user] } = await db.query(
    'SELECT id, email, name, role, password_hash FROM users WHERE email = $1', [email],
  );
  return user;
}

export async function findUserById(db, id) {
  const { rows: [user] } = await db.query('SELECT id, email, name, role FROM users WHERE id = $1', [id]);
  return user;
}
