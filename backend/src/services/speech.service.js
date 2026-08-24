import { randomUUID } from 'node:crypto';
import { query, queryOne } from '../db/pool.js';

const COLUMNS = `id, user_id, title, body, provider, voice, rate,
                 audio_path, mime_type, byte_size, char_count, created_at, updated_at`;

const DERIVED_TITLE_MAX = 60;
const FALLBACK_TITLE = 'Untitled speech';

/** DB row -> API shape. `text` is the API name for the `body` column. */
export function toPublicSpeech(row) {
  return {
    id: row.id,
    title: row.title,
    text: row.body,
    provider: row.provider,
    voice: row.voice,
    rate: Number(row.rate),
    audioUrl: row.audio_path ? `/api/speeches/${row.id}/audio` : null,
    mimeType: row.mime_type,
    byteSize: row.byte_size === null || row.byte_size === undefined ? null : Number(row.byte_size),
    charCount: Number(row.char_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** First line of `text`, whitespace collapsed, capped for the sidebar. */
export function deriveTitle(text) {
  const firstLine = String(text ?? '')
    .trim()
    .split(/\r?\n/, 1)[0]
    .replace(/\s+/g, ' ')
    .trim();

  if (!firstLine) return FALLBACK_TITLE;
  if (firstLine.length <= DERIVED_TITLE_MAX) return firstLine;
  return `${firstLine.slice(0, DERIVED_TITLE_MAX - 1).trimEnd()}…`;
}

export async function listSpeeches(userId) {
  // TIMESTAMP only has second precision, so id breaks ties to keep paging stable.
  return query(
    `SELECT ${COLUMNS} FROM speeches WHERE user_id = ? ORDER BY created_at DESC, id DESC`,
    [userId],
  );
}

export async function getSpeech(id, userId) {
  return queryOne(`SELECT ${COLUMNS} FROM speeches WHERE id = ? AND user_id = ?`, [id, userId]);
}

export async function createSpeech({
  userId,
  title,
  text,
  provider,
  voice = null,
  rate = 1,
  audioPath = null,
  mimeType = null,
  byteSize = null,
  charCount,
}) {
  const id = randomUUID();
  await query(
    `INSERT INTO speeches
       (id, user_id, title, body, provider, voice, rate, audio_path, mime_type, byte_size, char_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      title || deriveTitle(text),
      text,
      provider,
      voice,
      rate,
      audioPath,
      mimeType,
      byteSize,
      charCount ?? String(text ?? '').length,
    ],
  );
  return getSpeech(id, userId);
}

/** Returns the updated row, or null when the speech is not this user's. */
export async function renameSpeech(id, userId, title) {
  const existing = await getSpeech(id, userId);
  if (!existing) return null;

  await query('UPDATE speeches SET title = ? WHERE id = ? AND user_id = ?', [title, id, userId]);
  return getSpeech(id, userId);
}

/** Returns the row that was deleted (so callers can clean up its audio file), or null. */
export async function deleteSpeech(id, userId) {
  const row = await getSpeech(id, userId);
  if (!row) return null;

  await query('DELETE FROM speeches WHERE id = ? AND user_id = ?', [id, userId]);
  return row;
}
