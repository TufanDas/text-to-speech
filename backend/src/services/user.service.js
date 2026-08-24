import { randomUUID } from 'node:crypto';
import { query, queryOne } from '../db/pool.js';
import { hashPassword } from '../lib/password.js';
import { conflict } from '../lib/http.js';

const USER_COLUMNS = `id, email, password_hash, display_name, full_name, bio, phone, location,
       avatar_path, default_voice, default_rate, theme, created_at, updated_at`;

// camelCase patch key -> column name. Hardcoded, so a request body can never name
// its own column: the SET clause is built from these values only.
const EDITABLE_COLUMNS = {
  displayName: 'display_name',
  fullName: 'full_name',
  bio: 'bio',
  phone: 'phone',
  location: 'location',
  defaultVoice: 'default_voice',
  defaultRate: 'default_rate',
  theme: 'theme',
};

/** Row -> API shape. The only user serializer; never exposes password_hash. */
export function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    fullName: row.full_name,
    bio: row.bio,
    phone: row.phone,
    location: row.location,
    avatarUrl: row.avatar_path ? `/api/uploads/avatars/${row.avatar_path}` : null,
    defaultVoice: row.default_voice,
    defaultRate: Number(row.default_rate),
    theme: row.theme,
    createdAt: row.created_at,
  };
}

export function findUserByEmail(email) {
  return queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE email = ? LIMIT 1`, [email]);
}

export function findUserById(id) {
  return queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`, [id]);
}

/** Hash the password and insert the account. Throws 409 when the email is taken. */
export async function createUser({ email, password, displayName }) {
  const id = randomUUID();
  const passwordHash = await hashPassword(password);

  try {
    await query('INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)', [
      id,
      email,
      passwordHash,
      displayName,
    ]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('An account with that email already exists.');
    throw err;
  }

  return findUserById(id);
}

/**
 * Apply a partial update and return the reloaded row (or the current row when the
 * patch contains nothing updatable).
 */
export async function updateUserProfile(id, patch) {
  const assignments = [];
  const values = [];

  for (const [key, column] of Object.entries(EDITABLE_COLUMNS)) {
    if (!patch || !(key in patch)) continue;
    assignments.push(`${column} = ?`);
    values.push(patch[key]);
  }

  if (assignments.length > 0) {
    await query(`UPDATE users SET ${assignments.join(', ')} WHERE id = ?`, [...values, id]);
  }
  return findUserById(id);
}

export async function updateUserPassword(id, newHash) {
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, id]);
}

/** Store a bare avatar filename, or clear it with `null`. Returns the reloaded row. */
export async function setUserAvatar(id, filename) {
  await query('UPDATE users SET avatar_path = ? WHERE id = ?', [filename ?? null, id]);
  return findUserById(id);
}
