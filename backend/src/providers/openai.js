export const name = 'openai';

const ENDPOINT = 'https://api.openai.com/v1/audio/speech';
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'];

function apiKey() {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    throw Object.assign(
      new Error('OPENAI_API_KEY is not set. Add it to backend/.env or switch TTS_PROVIDER back to "local".'),
      { status: 500 },
    );
  }
  return key;
}

export async function listVoices() {
  return VOICES.map((id) => ({
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    locale: 'multi',
    gender: 'unknown',
  }));
}

export async function synthesize({ text, voice, rate }) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
      voice: VOICES.includes(voice) ? voice : 'alloy',
      input: text,
      speed: rate,
      response_format: 'mp3',
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw Object.assign(
      new Error(`OpenAI TTS request failed (${response.status}): ${detail.slice(0, 500)}`),
      { status: 502 },
    );
  }

  return {
    audio: Buffer.from(await response.arrayBuffer()),
    contentType: 'audio/mpeg',
  };
}
