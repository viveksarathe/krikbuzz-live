import bcrypt from 'bcrypt';

const workFactor = 12;
// An unused bcrypt digest keeps the same work factor on unknown-account logins.
const dummyHash = `$2b$${workFactor}$${'.'.repeat(53)}`;

export function hashPassword(password) {
  return bcrypt.hash(password, workFactor);
}

export function verifyPassword(password, hash = dummyHash) {
  return bcrypt.compare(password, hash);
}
