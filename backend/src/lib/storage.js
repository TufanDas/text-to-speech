import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Anchor on this file, not process.cwd(): the server must find its storage no matter
// which directory `node` was launched from.
const BACKEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const STORAGE_ROOT = join(BACKEND_ROOT, 'storage');
export const AUDIO_DIR = join(STORAGE_ROOT, 'audio');
export const AVATAR_DIR = join(STORAGE_ROOT, 'avatars');

/** Create the storage directories if they do not exist. Called once at boot. */
export async function ensureStorageDirs() {
  await mkdir(AUDIO_DIR, { recursive: true });
  await mkdir(AVATAR_DIR, { recursive: true });
}

function normalizeExtension(extension) {
  const cleaned = String(extension ?? '').trim().replace(/^\.+/, '').toLowerCase();
  // Only ever letters and digits, so a filename can never escape its directory.
  return /^[a-z0-9]{1,8}$/.test(cleaned) ? cleaned : 'bin';
}

async function save(dir, buffer, extension) {
  const filename = `${randomUUID()}.${normalizeExtension(extension)}`;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, filename), buffer);
  return filename;
}

/** Best-effort delete: a file that is already gone is not an error. */
async function remove(dir, filename) {
  if (!filename || typeof filename !== 'string') return;
  // Stored names are UUIDs; anything else is rejected rather than resolved.
  if (!/^[A-Za-z0-9._-]+$/.test(filename)) return;
  try {
    await unlink(join(dir, filename));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error(`Failed to delete ${join(dir, filename)}:`, err.message);
    }
  }
}

/** Write an audio buffer and return its bare filename. */
export async function saveAudio(buffer, extension) {
  return save(AUDIO_DIR, buffer, extension);
}

/** Write an avatar image buffer and return its bare filename. */
export async function saveAvatar(buffer, extension) {
  return save(AVATAR_DIR, buffer, extension);
}

export async function deleteAudio(filename) {
  return remove(AUDIO_DIR, filename);
}

export async function deleteAvatar(filename) {
  return remove(AVATAR_DIR, filename);
}
