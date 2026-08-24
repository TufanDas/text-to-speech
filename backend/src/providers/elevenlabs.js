export const name = 'elevenlabs';

const BASE_URL = 'https://api.elevenlabs.io/v1';

function apiKey() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) {
    throw Object.assign(
      new Error('ELEVENLABS_API_KEY is not set. Add it to backend/.env or switch TTS_PROVIDER back to "local".'),
      { status: 500 },
    );
  }
  return key;
}

export async function listVoices() {
  const response = await fetch(`${BASE_URL}/voices`, {
    headers: { 'xi-api-key': apiKey() },
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw Object.assign(
      new Error(`ElevenLabs voice list failed (${response.status}): ${detail.slice(0, 500)}`),
      { status: 502 },
    );
  }

  const { voices = [] } = await response.json();
  return voices.map((v) => ({
    id: v.voice_id,
    label: v.name,
    locale: v.labels?.language ?? 'multi',
    gender: v.labels?.gender ?? 'unknown',
  }));
}

export async function synthesize({ text, voice, rate }) {
  const voiceId = voice || process.env.ELEVENLABS_VOICE_ID;
  if (!voiceId) {
    throw Object.assign(
      new Error('No voice selected. Pass a voice id, or set ELEVENLABS_VOICE_ID in backend/.env.'),
      { status: 400 },
    );
  }

  const response = await fetch(`${BASE_URL}/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey(),
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2',
      // ElevenLabs clamps speed to 0.7-1.2, narrower than our 0.5-2.0 API range.
      voice_settings: { speed: Math.max(0.7, Math.min(1.2, rate)) },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw Object.assign(
      new Error(`ElevenLabs TTS request failed (${response.status}): ${detail.slice(0, 500)}`),
      { status: 502 },
    );
  }

  return {
    audio: Buffer.from(await response.arrayBuffer()),
    contentType: 'audio/mpeg',
  };
}
