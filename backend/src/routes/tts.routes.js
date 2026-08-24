import { Router } from 'express';
import { asyncRoute } from '../lib/http.js';
import { getProvider } from '../providers/index.js';

// Public engine metadata only. Synthesis lives in POST /api/speeches, which
// persists the audio it produces; there is no standalone /tts endpoint.
const router = Router();

// Liveness must not depend on the provider resolving: server.js deliberately boots with a
// misconfigured TTS_PROVIDER, so a typo there should degrade synthesis, not report the whole
// service down. /voices still throws, since it genuinely cannot answer without a provider.
router.get('/health', (req, res) => {
  let provider = 'unknown';
  try {
    provider = getProvider().name;
  } catch {
    // Reported at boot by server.js; nothing to add here.
  }
  res.json({ status: 'ok', provider });
});

router.get(
  '/voices',
  asyncRoute(async (req, res) => {
    const provider = getProvider();
    res.json({ provider: provider.name, voices: await provider.listVoices() });
  }),
);

export default router;
