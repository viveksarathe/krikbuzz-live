import { hashPassword, verifyPassword } from './password.js';
import { findCredentialsByEmail, insertUser } from './repository.js';
import { issueToken } from './tokens.js';

export async function signup(pool, authConfig, { email, name, password }) {
  const passwordHash = await hashPassword(password);
  const user = await insertUser(pool, { email, name, passwordHash, role: 'fan' });
  if (user) return { token: issueToken(user.id, authConfig), user };
}

export async function login(pool, authConfig, { email, password }) {
  const account = await findCredentialsByEmail(pool, email);
  const matches = await verifyPassword(password, account?.password_hash);
  if (!account || !matches) return;

  const { id, name, role } = account;
  return { token: issueToken(id, authConfig), user: { id, email: account.email, name, role } };
}
