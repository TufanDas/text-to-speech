import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir, platform } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const scriptsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts');

const EXEC_OPTIONS = { maxBuffer: 10 * 1024 * 1024, windowsHide: true, timeout: 60_000 };
const WORDS_PER_MINUTE = 175; // default speaking rate for `say` and `espeak`

export const name = 'local';

/** Run a command in a throwaway temp dir and return the WAV file it produced. */
async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'tts-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function missingBinary(binary, hint) {
  return Object.assign(
    new Error(`Local TTS needs "${binary}", which was not found. ${hint}`),
    { status: 500 },
  );
}

// ---------------------------------------------------------------------------
// Windows — System.Speech via PowerShell
// ---------------------------------------------------------------------------

async function windowsVoices() {
  const { stdout } = await execFileAsync(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(scriptsDir, 'win-voices.ps1')],
    EXEC_OPTIONS,
  );
  return JSON.parse(stdout).map((v) => ({
    id: v.Name,
    label: v.Name.replace(/^Microsoft /, '').replace(/ Desktop$/, ''),
    locale: v.Culture ?? '',
    gender: (v.Gender ?? '').toLowerCase(),
  }));
}

async function windowsSynthesize({ text, voice, rate }) {
  // System.Speech rate is an integer from -10 (slowest) to 10 (fastest); 0 is normal.
  const sapiRate = Math.max(-10, Math.min(10, Math.round((rate - 1) * 10)));

  return withTempDir(async (dir) => {
    const textFile = join(dir, 'input.txt');
    const outFile = join(dir, 'output.wav');
    await writeFile(textFile, text, 'utf8');

    const args = [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', join(scriptsDir, 'win-tts.ps1'),
      '-TextFile', textFile,
      '-OutFile', outFile,
      '-Rate', String(sapiRate),
    ];
    if (voice) args.push('-Voice', voice);

    await execFileAsync('powershell', args, EXEC_OPTIONS);
    return { audio: await readFile(outFile), contentType: 'audio/wav' };
  });
}

// ---------------------------------------------------------------------------
// macOS — the built-in `say` command
// ---------------------------------------------------------------------------

async function macVoices() {
  const { stdout } = await execFileAsync('say', ['-v', '?'], EXEC_OPTIONS);
  return stdout
    .split('\n')
    .map((line) => line.match(/^(.+?)\s+([a-z]{2}[-_][A-Z]{2})\s+#/))
    .filter(Boolean)
    .map(([, voiceName, locale]) => ({
      id: voiceName.trim(),
      label: voiceName.trim(),
      locale: locale.replace('_', '-'),
      gender: 'unknown',
    }));
}

async function macSynthesize({ text, voice, rate }) {
  return withTempDir(async (dir) => {
    const textFile = join(dir, 'input.txt');
    const outFile = join(dir, 'output.wav');
    await writeFile(textFile, text, 'utf8');

    const args = ['-f', textFile, '-o', outFile, '--data-format=LEI16@22050', '-r', String(Math.round(rate * WORDS_PER_MINUTE))];
    if (voice) args.push('-v', voice);

    await execFileAsync('say', args, EXEC_OPTIONS);
    return { audio: await readFile(outFile), contentType: 'audio/wav' };
  });
}

// ---------------------------------------------------------------------------
// Linux — espeak-ng
// ---------------------------------------------------------------------------

async function linuxVoices() {
  const { stdout } = await execFileAsync('espeak-ng', ['--voices'], EXEC_OPTIONS);
  return stdout
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    // Columns: Pty  Language  Age/Gender  VoiceName  File  Other Languages
    .filter((cols) => cols.length >= 4)
    .map((cols) => ({ id: cols[3], label: cols[3], locale: cols[1], gender: 'unknown' }));
}

async function linuxSynthesize({ text, voice, rate }) {
  return withTempDir(async (dir) => {
    const textFile = join(dir, 'input.txt');
    const outFile = join(dir, 'output.wav');
    await writeFile(textFile, text, 'utf8');

    const args = ['-f', textFile, '-w', outFile, '-s', String(Math.round(rate * WORDS_PER_MINUTE))];
    if (voice) args.push('-v', voice);

    await execFileAsync('espeak-ng', args, EXEC_OPTIONS);
    return { audio: await readFile(outFile), contentType: 'audio/wav' };
  });
}

// ---------------------------------------------------------------------------

const backends = {
  win32: { listVoices: windowsVoices, synthesize: windowsSynthesize, binary: 'powershell', hint: 'It ships with Windows — check that it is on PATH.' },
  darwin: { listVoices: macVoices, synthesize: macSynthesize, binary: 'say', hint: 'It ships with macOS — check that it is on PATH.' },
  linux: { listVoices: linuxVoices, synthesize: linuxSynthesize, binary: 'espeak-ng', hint: 'Install it with: sudo apt install espeak-ng' },
};

function backend() {
  const found = backends[platform()];
  if (!found) {
    throw Object.assign(
      new Error(`Local TTS is not supported on "${platform()}". Set TTS_PROVIDER to a cloud provider instead.`),
      { status: 500 },
    );
  }
  return found;
}

export async function listVoices() {
  const { listVoices: list, binary, hint } = backend();
  try {
    return await list();
  } catch (err) {
    if (err.code === 'ENOENT') throw missingBinary(binary, hint);
    throw err;
  }
}

export async function synthesize(options) {
  const { synthesize: run, binary, hint } = backend();
  try {
    return await run(options);
  } catch (err) {
    if (err.code === 'ENOENT') throw missingBinary(binary, hint);
    if (err.killed) throw Object.assign(new Error('Local TTS timed out. Try shorter text.'), { status: 504 });
    throw Object.assign(new Error(`Local TTS failed: ${err.stderr?.trim() || err.message}`), { status: 500 });
  }
}
