import jwt from 'jsonwebtoken';

export const COOKIE_NAME = 'tts_token';

const DEFAULT_EXPIRES_IN = '7d';
const MIN_SECRET_LENGTH = 32;
const FALLBACK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// Length alone is not enough: the shipped .env.example placeholder was long enough to pass a
// length check, so anyone who had read the template could forge a cookie for any account.
const PLACEHOLDER_SECRET = /change-?me|dev-only|placeholder|example|your-?secret|^secret/i;

const HOW_TO_GENERATE =
  '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"';

const secret = process.env.JWT_SECRET?.trim();
if (!secret) {
  throw new Error(`JWT_SECRET is not set. Put a random value in backend/.env:\n${HOW_TO_GENERATE}`);
}
if (secret.length < MIN_SECRET_LENGTH) {
  throw new Error(
    `JWT_SECRET is too short (${secret.length} chars, need ${MIN_SECRET_LENGTH}). ` +
      `Generate one:\n${HOW_TO_GENERATE}`,
  );
}
if (PLACEHOLDER_SECRET.test(secret)) {
  throw new Error(
    'JWT_SECRET still looks like a placeholder. A guessable secret lets anyone forge a ' +
      `session cookie for any account. Generate a real one:\n${HOW_TO_GENERATE}`,
  );
}
if (new Set(secret).size < 8) {
  throw new Error(
    `JWT_SECRET has too little variety (${new Set(secret).size} distinct characters). ` +
      `Generate one:\n${HOW_TO_GENERATE}`,
  );
}

const UNIT_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

/** Milliseconds for a simple "7d" / "12h" / bare-seconds expiry, or null when unrecognised. */
function expiryToMs(value) {
  const match = /^\s*(\d+)\s*([smhd])?\s*$/i.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!amount) return null;
  // jsonwebtoken reads a bare number as seconds.
  return amount * UNIT_MS[(match[2] || 's').toLowerCase()];
}

// Resolve the token lifetime and the cookie lifetime from the same value so they can never
// disagree. An expiry jsonwebtoken would reject must be caught here, not at the first login.
const configured = process.env.JWT_EXPIRES_IN?.trim() || DEFAULT_EXPIRES_IN;
let expiresIn = configured;
let maxAge = expiryToMs(configured);
if (maxAge === null) {
  console.warn(
    `JWT_EXPIRES_IN="${configured}" is not a supported value (use e.g. 7d, 12h, 30m). ` +
      `Falling back to ${DEFAULT_EXPIRES_IN}.`,
  );
  expiresIn = DEFAULT_EXPIRES_IN;
  maxAge = FALLBACK_MAX_AGE_MS;
} else if (/^\d+$/.test(configured)) {
  // jsonwebtoken reads a bare *string* as milliseconds but a number as seconds; pass a
  // number so "3600" means an hour, matching maxAge above.
  expiresIn = Number(configured);
}

/** Sign a session token for a user id. */
export function signToken(userId) {
  return jwt.sign({ sub: userId }, secret, { expiresIn });
}

/** Decode and verify a token. Throws when it is missing, malformed or expired. */
export function verifyToken(token) {
  return jwt.verify(token, secret);
}

/** Cookie options shared by the login/signup/logout routes. */
export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
    maxAge,
  };
}
