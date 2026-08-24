import * as local from './local.js';
import * as openai from './openai.js';
import * as elevenlabs from './elevenlabs.js';

const providers = { local, openai, elevenlabs };

/**
 * Resolve the active provider from the TTS_PROVIDER env var.
 * Every provider exports { name, listVoices(), synthesize({ text, voice, rate }) }
 * and synthesize() resolves to { audio: Buffer, contentType: string }.
 */
export function getProvider() {
  const requested = (process.env.TTS_PROVIDER || 'local').toLowerCase();
  const provider = providers[requested];
  if (!provider) {
    throw Object.assign(
      new Error(`Unknown TTS_PROVIDER "${requested}". Valid values: ${Object.keys(providers).join(', ')}.`),
      { status: 500 },
    );
  }
  return provider;
}
