import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';

import { assertConnection, dbConfig } from './db/pool.js';
import { HttpError } from './lib/http.js';
import { AVATAR_DIR, ensureStorageDirs } from './lib/storage.js';
import { getProvider } from './providers/index.js';
import ttsRouter from './routes/tts.routes.js';
import authRouter from './routes/auth.routes.js';
import profileRouter from './routes/profile.routes.js';
import speechRouter from './routes/speech.routes.js';

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
// credentials:true is required: the session is an httpOnly cookie, so the browser
// only sends it when the origin is echoed back explicitly (never '*').
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  }),
);

// Avatars are the only public files. Audio stays private and is streamed by
// GET /api/speeches/:id/audio after the ownership check.
app.use(
  '/api/uploads/avatars',
  express.static(AVATAR_DIR, {
    maxAge: '1h',
    fallthrough: false,
    index: false,
    dotfiles: 'deny',
  }),
);

// Everything below this line is per-user. Express puts an ETag on every JSON body, and with no
// Cache-Control a heuristically-caching browser or a shared proxy could reuse one account's
// profile or history for another — or keep showing it after logout. `no-cache` still lets the
// browser store the bytes (so audio seeking and replay work) but forces revalidation, and
// revalidation re-runs `authenticate`. `private` keeps shared caches out entirely.
// The avatar mount above is deliberately before this and keeps its own max-age.
app.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-cache');
  next();
});

app.use('/api', ttsRouter);
app.use('/api/auth', authRouter);
app.use('/api/profile', profileRouter);
app.use('/api/speeches', speechRouter);

app.use((req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` });
});

// Messages sent in place of an error we did not write ourselves.
const GENERIC_MESSAGE = {
  400: 'Bad request.',
  401: 'Authentication required.',
  403: 'Forbidden.',
  404: 'Not found.',
  409: 'Conflict.',
  413: 'Payload too large.',
  415: 'Unsupported media type.',
};

app.use((err, req, res, _next) => {
  let status = err.status || err.statusCode || 500;
  let message = err.message || '';
  // Echo only messages a route deliberately wrote for the client. Errors from the driver, fs
  // or serve-static carry absolute paths and SQL text — serve-static's 404 for a missing
  // avatar is an ENOENT whose message spells out the install directory.
  let expose = err instanceof HttpError || err.expose === true;

  if (err.code === 'LIMIT_FILE_SIZE') {
    // Backstop: the avatar route maps this itself, so this only fires for a new upload path.
    status = 413;
    message = 'Image must be 2 MB or smaller.';
    expose = true;
  } else if (err.name === 'MulterError') {
    status = 400;
    expose = true;
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body is not valid JSON.';
    expose = true;
  }

  if (status >= 500) {
    console.error(err);
    // Stack traces and driver messages (SQL text, credentials) never reach the client.
    expose = false;
  }

  if (!expose || !message) {
    message = GENERIC_MESSAGE[status] || 'Internal server error.';
  }

  // A failure part-way through an audio stream leaves nothing to negotiate.
  if (res.headersSent) return res.end();
  res.status(status).json({ error: message });
});

async function main() {
  await ensureStorageDirs();

  try {
    await assertConnection();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  let provider = 'unknown';
  try {
    provider = getProvider().name;
  } catch (err) {
    // Not fatal: accounts and history still work, synthesis will 500 until it is fixed.
    console.error(`TTS provider misconfigured: ${err.message}`);
  }

  app.listen(PORT, () => {
    console.log(`TTS backend listening on http://localhost:${PORT}`);
    console.log(`Provider: ${provider}`);
    console.log(`Database: ${dbConfig.user}@${dbConfig.host}:${dbConfig.port}/${dbConfig.database}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
