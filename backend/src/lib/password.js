import { hash, compare } from 'bcryptjs';

const COST = 12;
const MIN_LENGTH = 8;
const MAX_LENGTH = 200;
// bcrypt only reads the first 72 bytes of the input; anything past that would be
// silently ignored, so reject it instead of accepting a password we cannot verify in full.
const MAX_BYTES = 72;

/** Hash a plaintext password. bcrypt embeds the salt in the returned string. */
export async function hashPassword(plain) {
  return hash(plain, COST);
}

/** Compare a plaintext password against a stored bcrypt hash. */
export async function verifyPassword(plain, hashed) {
  if (typeof plain !== 'string' || typeof hashed !== 'string' || !hashed) return false;
  try {
    return await compare(plain, hashed);
  } catch {
    // A malformed hash in the database should read as "wrong password", not a 500.
    return false;
  }
}

/** Returns null when the password is acceptable, otherwise a message for the client. */
export function validatePasswordStrength(plain) {
  if (typeof plain !== 'string' || plain.length === 0) {
    return 'Password is required.';
  }
  if (plain.length < MIN_LENGTH) {
    return `Password must be at least ${MIN_LENGTH} characters.`;
  }
  if (plain.length > MAX_LENGTH) {
    return `Password must be at most ${MAX_LENGTH} characters.`;
  }
  if (Buffer.byteLength(plain, 'utf8') > MAX_BYTES) {
    return `Password must be at most ${MAX_BYTES} bytes long (accented and emoji characters count as more than one).`;
  }
  if (!/\p{L}/u.test(plain)) {
    return 'Password must contain at least one letter.';
  }
  if (!/\d/.test(plain)) {
    return 'Password must contain at least one digit.';
  }
  return null;
}
