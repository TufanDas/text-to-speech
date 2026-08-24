import { Router } from 'express';
import path from 'node:path';
import authenticate from '../middleware/authenticate.js';
import { asyncRoute, notFound } from '../lib/http.js';
import { requireString, optionalString, clampRate } from '../lib/validation.js';
import { AUDIO_DIR, saveAudio, deleteAudio } from '../lib/storage.js';
import { getProvider } from '../providers/index.js';
import {
  toPublicSpeech,
  deriveTitle,
  listSpeeches,
  getSpeech,
  createSpeech,
  renameSpeech,
  deleteSpeech,
} from '../services/speech.service.js';

const router = Router();

const MAX_TEXT_LENGTH = 5000;
const MAX_TITLE_LENGTH = 120;
const MAX_VOICE_LENGTH = 120;

// Mounted at /api/speeches; every route below is scoped to the signed-in user.
router.use(authenticate);

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const rows = await listSpeeches(req.userId);
    res.json({ speeches: rows.map(toPublicSpeech) });
  }),
);

router.post(
  '/',
  asyncRoute(async (req, res) => {
    const { text, voice, rate, title } = req.body ?? {};

    const body = requireString(text, 'text', { min: 1, max: MAX_TEXT_LENGTH });
    const chosenVoice = optionalString(voice, 'voice', { max: MAX_VOICE_LENGTH });
    const chosenRate = clampRate(rate);
    const chosenTitle = optionalString(title, 'title', { max: MAX_TITLE_LENGTH });

    const provider = getProvider();
    const { audio, contentType } = await provider.synthesize({
      text: body,
      voice: chosenVoice ?? undefined,
      rate: chosenRate,
    });

    const filename = await saveAudio(audio, contentType.includes('mpeg') ? 'mp3' : 'wav');

    try {
      const row = await createSpeech({
        userId: req.userId,
        title: chosenTitle || deriveTitle(body),
        text: body,
        provider: provider.name,
        voice: chosenVoice,
        rate: chosenRate,
        audioPath: filename,
        mimeType: contentType,
        byteSize: audio.length,
        charCount: body.length,
      });
      res.status(201).json({ speech: toPublicSpeech(row) });
    } catch (err) {
      // The file is only reachable through its DB row, so drop it rather than orphan it.
      await deleteAudio(filename);
      throw err;
    }
  }),
);

router.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const row = await getSpeech(req.params.id, req.userId);
    if (!row) throw notFound('Speech not found.');
    res.json({ speech: toPublicSpeech(row) });
  }),
);

router.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const title = requireString(req.body?.title, 'title', { min: 1, max: MAX_TITLE_LENGTH });
    const row = await renameSpeech(req.params.id, req.userId, title);
    if (!row) throw notFound('Speech not found.');
    res.json({ speech: toPublicSpeech(row) });
  }),
);

router.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const row = await deleteSpeech(req.params.id, req.userId);
    if (!row) throw notFound('Speech not found.');
    if (row.audio_path) await deleteAudio(row.audio_path);
    res.status(204).end();
  }),
);

router.get(
  '/:id/audio',
  asyncRoute(async (req, res) => {
    const row = await getSpeech(req.params.id, req.userId);
    if (!row || !row.audio_path) throw notFound('Audio not found.');

    // The filename comes from the row, never from the URL.
    const absolutePath = path.join(AUDIO_DIR, row.audio_path);

    const headers = {
      'Content-Type': row.mime_type || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
    };
    if (row.byte_size !== null && row.byte_size !== undefined) {
      headers['Content-Length'] = String(row.byte_size);
    }

    await new Promise((resolve, reject) => {
      // `headers` is applied only on a successful transfer, so a miss still answers as JSON.
      res.sendFile(absolutePath, { acceptRanges: true, headers }, (err) => {
        if (!err || res.headersSent) resolve();
        else reject(err);
      });
    }).catch((err) => {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR' || err.status === 404) {
        throw notFound('Audio not found.');
      }
      throw err;
    });
  }),
);

export default router;
