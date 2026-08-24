import { badRequest } from './http.js';

const MIN_RATE = 0.5;
const MAX_RATE = 2;
const DEFAULT_RATE = 1;
const MAX_EMAIL_LENGTH = 255;

// Pragmatic, not RFC 5322: one @, no spaces, a dotted domain with a real TLD.
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/**
 * Require a non-empty string. Trims unless `trim: false` is passed, which matters for
 * passwords — leading/trailing spaces there are part of the secret.
 */
export function requireString(value, field, { min = 1, max, trim = true } = {}) {
  if (typeof value !== 'string') {
    throw badRequest(`"${field}" is required and must be a string.`);
  }
  const result = trim ? value.trim() : value;
  if (result.length === 0) {
    throw badRequest(`"${field}" is required.`);
  }
  if (result.length < min) {
    throw badRequest(`"${field}" must be at least ${min} characters.`);
  }
  if (max !== undefined && result.length > max) {
    throw badRequest(`"${field}" must be at most ${max} characters.`);
  }
  return result;
}

/** Optional trimmed string; blank and absent both become null so the column stores NULL. */
export function optionalString(value, field, { max } = {}) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw badRequest(`"${field}" must be a string.`);
  }
  const result = value.trim();
  if (result.length === 0) return null;
  if (max !== undefined && result.length > max) {
    throw badRequest(`"${field}" must be at most ${max} characters.`);
  }
  return result;
}

/** Lowercase and trim an email address, rejecting anything that is not plausibly one. */
export function normalizeEmail(value) {
  if (typeof value !== 'string') {
    throw badRequest('"email" is required and must be a string.');
  }
  const email = value.trim().toLowerCase();
  if (email.length === 0) {
    throw badRequest('"email" is required.');
  }
  if (email.length > MAX_EMAIL_LENGTH) {
    throw badRequest(`"email" must be at most ${MAX_EMAIL_LENGTH} characters.`);
  }
  if (!EMAIL_RE.test(email)) {
    throw badRequest('Enter a valid email address.');
  }
  return email;
}

/** Coerce and clamp a speaking rate into [0.5, 2]; anything unusable becomes 1. */
export function clampRate(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_RATE;
  const rate = Number(value);
  if (!Number.isFinite(rate)) return DEFAULT_RATE;
  const clamped = Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
  // The rate columns are DECIMAL(3,2), so keep what we send and what we read back identical.
  return Math.round(clamped * 100) / 100;
}
