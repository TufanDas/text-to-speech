# Text to Speech

A text-to-speech studio with accounts: sign up, synthesise speech, and keep every clip in a
chat-style history you can rename and replay.

| Folder | Stack | Port | Role |
| --- | --- | --- | --- |
| `backend/` | Node.js + Express 5 + MySQL | 5000 | REST API: auth, profiles, synthesis, history |
| `frontend/` | React 19 + Vite 7 | 5173 | Studio UI, sidebar history, profile page, light/dark themes |

The backend ships with three interchangeable engines. The default, `local`, needs **no API key
and no internet** — it drives the speech engine already built into your OS.

## Getting started

**1. Install dependencies** (once per project):

```bash
cd backend && npm install && cd ../frontend && npm install
```

**2. Create the backend config** from the template:

```bash
cp backend/.env.example backend/.env
```

**3. Set a session secret.** `JWT_SECRET` is left empty in the template and the server refuses to
start without it — a guessable secret would let anyone forge a session cookie for any account.
Generate one and paste it into `backend/.env`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**4. Point `DB_*` at your MySQL/MariaDB server.** The defaults are `root` with no password on
`127.0.0.1:3307`. If you run XAMPP alongside a standalone MySQL Server, MariaDB is usually pushed
off 3306 — check `xampp/mysql/bin/my.ini` for the real port.

**5. Create the schema.** Safe to re-run; it creates the database and both tables if absent:

```bash
cd backend && npm run migrate
```

**6. Run the two servers** in **separate terminals**:

```bash
cd backend && npm run dev
```

```bash
cd frontend && npm run dev
```

Open http://localhost:5173 and create an account. Vite proxies `/api/*` to the backend, so there
is no CORS setup in dev.

## API

The session is a signed **httpOnly cookie** (`tts_token`), set by signup/login. Everything under
`/api/profile` and `/api/speeches` requires it; the browser sends it automatically, and `curl`
needs a cookie jar (`-c` to save, `-b` to send).

| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | — | Liveness plus the active provider name |
| `GET` | `/api/voices` | — | Voices the active provider offers |
| `POST` | `/api/auth/signup` | — | `{ email, password, displayName }` → sets the cookie |
| `POST` | `/api/auth/login` | — | `{ email, password }` → sets the cookie |
| `POST` | `/api/auth/logout` | — | Clears the cookie |
| `GET` | `/api/auth/me` | ✓ | The signed-in user |
| `PATCH` | `/api/profile` | ✓ | Personal details and preferences (`theme`, `defaultVoice`, `defaultRate`, …) |
| `PATCH` | `/api/profile/password` | ✓ | `{ currentPassword, newPassword }` |
| `POST` | `/api/profile/avatar` | ✓ | Multipart, field `avatar` — PNG/JPEG/WebP, max 2 MB |
| `DELETE` | `/api/profile/avatar` | ✓ | Remove the profile photo |
| `GET` | `/api/speeches` | ✓ | The signed-in user's history, newest first |
| `POST` | `/api/speeches` | ✓ | `{ text, voice?, rate?, title? }` → synthesises **and** saves |
| `GET` | `/api/speeches/:id` | ✓ | One speech |
| `PATCH` | `/api/speeches/:id` | ✓ | `{ title }` — rename |
| `DELETE` | `/api/speeches/:id` | ✓ | Delete the row and its audio file |
| `GET` | `/api/speeches/:id/audio` | ✓ | Stream the audio (`audio/wav` or `audio/mpeg`) |

Synthesis is `POST /api/speeches`, not a standalone endpoint — every clip is persisted so it can
appear in the history. `text` is required and capped at 5000 characters; `rate` is a speed
multiplier from `0.5` to `2` (default `1`). Omit `title` and one is derived from the text.

Speeches are scoped to their owner: another account's id returns `404`, never someone else's
audio.

```bash
# sign up (saves the cookie to jar.txt)
curl -s -c jar.txt -X POST http://localhost:5000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"me@example.com\",\"password\":\"Str0ngPass!23\",\"displayName\":\"Me\"}"

# synthesise and save
curl -s -b jar.txt -X POST http://localhost:5000/api/speeches \
  -H "Content-Type: application/json" \
  -d "{\"text\":\"Hello from the command line\",\"rate\":1}"

# download the audio for the id returned above
curl -s -b jar.txt http://localhost:5000/api/speeches/<id>/audio --output speech.wav
```

## Data

Two tables, created by `npm run migrate` (see `backend/src/db/schema.sql`):

- **`users`** — credentials plus profile fields and preferences. Passwords are **bcrypt** hashes
  at cost 12; bcrypt generates and embeds a per-user salt, so no plaintext or reusable digest is
  ever stored.
- **`speeches`** — one row per clip (title, text, provider, voice, rate, size), with
  `ON DELETE CASCADE` from `users`.

Audio and avatars live on disk under `backend/storage/`; only the filename is stored in the
database. Avatars are served as static files, audio only through the authenticated route above.

## Switching engine

Set `TTS_PROVIDER` in `backend/.env`:

- **`local`** (default) — offline, free, robotic. Windows `System.Speech`, macOS `say`,
  Linux `espeak-ng` (`sudo apt install espeak-ng`). Returns WAV.
- **`openai`** — needs `OPENAI_API_KEY`. Very natural voices. Returns MP3.
- **`elevenlabs`** — needs `ELEVENLABS_API_KEY`. The most natural voices. Returns MP3.

Adding another engine means adding one file in `backend/src/providers/` that exports `name`,
`listVoices()` and `synthesize({ text, voice, rate })`, then registering it in
`providers/index.js`. Nothing else changes — the routes and the UI are provider-agnostic.

## Layout

```
text_to_speech/
├── docs/ARCHITECTURE.md             # the contract the two projects are built against
├── backend/
│   ├── .env.example
│   ├── storage/                     # generated audio + avatars (gitignored)
│   └── src/
│       ├── server.js                # Express app, middleware, error handling
│       ├── db/
│       │   ├── pool.js              # mysql2 pool + session settings
│       │   ├── schema.sql           # users + speeches
│       │   └── migrate.js           # npm run migrate
│       ├── lib/                     # password, tokens, http, storage, validation
│       ├── middleware/              # authenticate (cookie → req.userId), upload
│       ├── services/                # user + speech queries and serializers
│       ├── routes/                  # auth, profile, speeches, tts
│       ├── providers/
│       │   ├── index.js             # picks the engine from TTS_PROVIDER
│       │   ├── local.js             # OS speech engine, per-platform
│       │   ├── openai.js
│       │   └── elevenlabs.js
│       └── scripts/                 # PowerShell helpers used by local.js on Windows
└── frontend/
    ├── vite.config.js               # dev proxy → localhost:5000
    └── src/
        ├── main.jsx                 # providers: Router → Auth → Theme
        ├── App.jsx                  # routes + the app shell (top bar, sidebar)
        ├── context/                 # AuthContext, ThemeContext
        ├── components/              # TopBar, Sidebar, ProfileMenu, Avatar, Spinner
        ├── pages/                   # Login, Signup, Studio, Profile
        ├── lib/api.js               # fetch wrappers (credentials: 'include')
        └── styles.css               # design tokens + light/dark themes
```

## UI notes

- **Themes** — the top-bar button flips light/dark; the profile page also offers **System**,
  which follows the OS. The choice is saved to your account, so it follows you to another
  browser, and cached in `localStorage` so there is no flash of the wrong theme on load.
- **History** — the hamburger at top left toggles the sidebar. Click a title to reload that
  clip, double-click (or use the pencil) to rename it inline. Deleting asks first, in the row
  itself: the trash icon turns into **Delete?** with a tick and a cross, and only the tick
  removes the clip (`Escape` or the cross cancels). Below 860px the sidebar becomes an overlay
  and closes after you pick something.
