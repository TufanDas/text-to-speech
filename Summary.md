# Speech Studio — System Summary & Interview Brief

A full-stack text-to-speech application: users sign up, type text, pick a voice and a speed, and
get back playable audio that is saved to a per-user history they can replay, rename and delete.

**Stack:** React 19 + Vite 7 (frontend) · Node.js + Express 5 (backend REST API) · MySQL/MariaDB
(persistence) · pluggable TTS engine (local OS speech engine by default, OpenAI or ElevenLabs
optionally). All JavaScript is ESM, no TypeScript.

---

## 1. The 60-second pitch

> "It's a text-to-speech studio with accounts. The frontend is a React 19 SPA built with Vite;
> the backend is an Express 5 REST API backed by MySQL. A user signs up, the server issues a JWT
> in an httpOnly cookie, and every subsequent call is authenticated from that cookie. When they
> submit text, one endpoint — `POST /api/speeches` — synthesises the audio, writes the WAV or MP3
> to disk with a UUID filename, and inserts a row that points at it, so synthesis and persistence
> can't drift apart. The audio itself is never a public URL: it's streamed back through an
> authenticated route that resolves the filename from the row after checking `user_id`, so one
> account can never reach another's clips. The synthesis engine sits behind a three-function
> interface, so the same app runs offline against the OS speech engine or against OpenAI /
> ElevenLabs by changing one environment variable — the routes and the UI don't know the
> difference."

Then stop and let them pick a thread. The most likely follow-ups are auth, the provider
abstraction, and why audio lives on disk instead of in the database — all covered below.

---

## 2. Architecture at a glance

```
Browser (localhost:5173)                    Express API (localhost:5000)
┌──────────────────────────┐                ┌────────────────────────────────────┐
│ React 19 SPA             │                │ cookieParser → json → cors         │
│  AuthContext (session)   │  fetch /api/*  │ static /api/uploads/avatars        │
│  ThemeContext (light/dk) │ ─────────────► │ Cache-Control: private, no-cache   │
│  Router: / /s/:id        │  cookie rides  │                                    │
│         /login /signup   │  along         │ /api            → tts.routes       │
│         /profile         │                │ /api/auth       → auth.routes      │
│                          │ ◄───────────── │ /api/profile    → profile.routes   │
│  Vite dev proxy /api ────┘   JSON / audio │ /api/speeches   → speech.routes    │
└──────────────────────────┘                │        ↓ authenticate middleware   │
                                            │   services → db/pool (mysql2)      │
                                            │   providers → local | openai | 11L │
                                            └────────┬──────────────┬────────────┘
                                                     │              │
                                          MySQL/MariaDB      backend/storage/
                                          users, speeches    audio/*.wav|mp3
                                          (port 3307 here)   avatars/*.png|jpg|webp
```

Layering in the backend is strict and one-directional:

**route** (HTTP: validate input, set status codes) → **service** (SQL + row⇄API serialisation) →
**pool** (mysql2 prepared statements). Routes never write SQL; services never touch `req`/`res`.
Cross-cutting helpers live in `lib/` (`http`, `password`, `tokens`, `storage`, `validation`) and
`middleware/` (`authenticate`, `upload`). This is the answer to "how is your code organised?" —
you can name the layer any file belongs to and what it is forbidden from doing.

---

## 3. Every package, and why it is there

### Backend — 8 direct dependencies (112 packages installed in total)

| Package | Version | What it does here | Why this one / what I'd say |
| --- | --- | --- | --- |
| `express` | 5.2.1 | HTTP server, routing, middleware chain, error handling | Express 5 matters: async route handlers that reject are forwarded to the error middleware automatically. The project still wraps handlers in `asyncRoute()` so the behaviour is explicit and identical on Express 4. |
| `mysql2` | 3.23.4 | MySQL/MariaDB driver — connection pool + prepared statements | Chosen over `mysql` for the native promise API (`mysql2/promise`) and real prepared statements via `execute()`. Used through a single `pool.js` wrapper. |
| `bcryptjs` | 3.0.3 | Password hashing at cost 12 | Pure-JS, so no native build toolchain on Windows. Slower than native `bcrypt`, which is irrelevant at login volume. bcrypt generates and embeds a per-user salt, so there is no salt column. |
| `jsonwebtoken` | 9.0.3 | Signs and verifies the session token (`HS256`, payload `{ sub: userId }`) | Standard, well-audited. The token is stored in a cookie, not localStorage. |
| `cookie-parser` | 1.4.7 | Parses `Cookie:` into `req.cookies` so `authenticate` can read `tts_token` | Tiny; the alternative is parsing the header by hand. |
| `cors` | 2.8.6 | Cross-origin headers with `credentials: true` and an explicit origin | Needed in production where the SPA is served from a different origin. In dev the Vite proxy makes it same-origin, so CORS is effectively inert. |
| `multer` | 2.2.0 | Multipart parsing for the avatar upload — memory storage, 2 MB limit, 1 file | `express.json()` cannot read multipart. Memory storage (not disk) so the bytes can be sniffed and validated *before* anything is written. |
| `dotenv` | 17.4.2 | Loads `backend/.env` into `process.env` | Keeps secrets and per-machine config (DB port, API keys) out of the code and out of git. |

Notably **absent**, and worth saying out loud before they ask: no ORM (Sequelize/Prisma) — raw
parameterised SQL through one thin wrapper; no `helmet`; no rate limiter; no test runner. See §9.

### Frontend — 3 dependencies + 2 dev (119 packages installed)

| Package | Version | Role |
| --- | --- | --- |
| `react` / `react-dom` | 19.2.8 | UI library. Function components and hooks only — no class components. |
| `react-router-dom` | 7.18.2 | Client-side routing: nested routes, `Outlet` + `useOutletContext` for the app shell, `Navigate` for auth redirects, `useMatch` to derive the active sidebar item from the URL. |
| `vite` | 7.3.6 | Dev server with HMR and the `/api` → `:5000` proxy; production bundler (`npm run build`). |
| `@vitejs/plugin-react` | 5.2.0 | JSX transform + React Fast Refresh. |

Zero UI libraries: no Tailwind, no MUI, no state manager. Styling is one hand-written
`styles.css` (~1050 lines) built on CSS custom properties; state is React Context plus local
`useState`. That is a defensible answer — "the app has two pieces of global state (session and
theme), which Context handles without a 40 KB dependency."

### Runtime tools, not npm packages

The default `local` provider shells out to whatever speech engine the OS already has:
**Windows** `System.Speech` via two PowerShell scripts, **macOS** the `say` command,
**Linux** `espeak-ng`. Cost: zero. No API key, no network.

---

## 4. Data model

Two tables, InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`, created by an idempotent `schema.sql`
(`CREATE TABLE IF NOT EXISTS`) that `npm run migrate` applies.

**`users`** — `id` CHAR(36) PK · `email` UNIQUE · `password_hash` · `display_name` ·
`full_name` · `bio` · `phone` · `location` · `avatar_path` · `default_voice` ·
`default_rate` DECIMAL(3,2) · `theme` ENUM('light','dark','system') · `created_at` · `updated_at`

**`speeches`** — `id` CHAR(36) PK · `user_id` FK→`users` ON DELETE CASCADE · `title` ·
`body` TEXT · `provider` · `voice` · `rate` DECIMAL(3,2) · `audio_path` · `mime_type` ·
`byte_size` · `char_count` · `created_at` · `updated_at`

Decisions an interviewer can dig into:

- **`CHAR(36)` UUIDs, generated in Node** with `crypto.randomUUID()`, not auto-increment ints.
  MariaDB 10.4 has no native UUID type and no `INSERT ... RETURNING`, so the id is known before
  the insert and nothing depends on `insertId`. UUIDs also mean an id in a URL leaks nothing
  about how many rows exist. The cost is a wider primary key and non-sequential inserts into the
  clustered index — acceptable at this scale, and the honest thing to say if pushed.
- **`DECIMAL(3,2)` for rate, not FLOAT.** Exact values; `0.5`–`2.00` fits in three digits. The
  pool sets `decimalNumbers: true` so the driver returns JS numbers instead of strings, and both
  the API and the DB round to two places so what is written and what is read back are identical.
- **`CHECK (rate BETWEEN 0.50 AND 2.00)`** on both tables — the same rule the API enforces,
  restated where it cannot be bypassed.
- **`KEY idx_speeches_user_created (user_id, created_at)`** exists specifically for the sidebar
  query `WHERE user_id = ? ORDER BY created_at DESC`. Composite order matters: equality column
  first, then the sort column.
- **`ON DELETE CASCADE`** so deleting an account takes its history with it. (There is no
  delete-account endpoint yet — the constraint is there so the data model is correct regardless.)
- **Audio and avatars are files, not BLOBs.** The DB stores a bare filename
  (`b07bde9e-….wav`), never a path. Rationale: BLOBs bloat backups and every row read, and the
  filesystem streams bytes and handles HTTP range requests far better. Trade-off, stated
  honestly: two stores can drift, so the code deletes the file if the insert fails and deletes
  the file only after the row is gone.
- **`snake_case` in the database, `camelCase` over HTTP.** One serializer per table
  (`toPublicUser`, `toPublicSpeech`) is the only place the two naming worlds meet — which is also
  the one place that can leak `password_hash`, so it is easy to audit.
- **`ORDER BY created_at DESC, id DESC`** — `TIMESTAMP` only has second precision, so two clips
  generated in the same second need a tiebreaker or the order is non-deterministic.

---

## 5. How it works — request traces

### 5.1 Signup and login (how a session begins)

`POST /api/auth/signup` normalises the email (trim + lowercase, pragmatic regex), validates the
display name (2–80 chars) and the password strength, then `createUser()` hashes with bcrypt cost
12 and inserts. A duplicate email surfaces as MySQL error `ER_DUP_ENTRY`, which is translated to
**409 Conflict** — the uniqueness check is the database's, not a read-then-write in application
code, so there is no race between two simultaneous signups. Success signs a JWT, sets it as a
cookie, and returns **201** with the public user object.

`POST /api/auth/login` is deliberately different in two ways:

1. It does **not** run the email through `normalizeEmail()`. A malformed address must fail with
   the same generic **401** as a wrong password, not a 400 that reveals the address was never
   valid.
2. When no account matches, it still runs `bcrypt.compare` against a hard-coded dummy hash of
   the same cost. Otherwise "unknown email" would return in ~1 ms and "wrong password" in
   ~200 ms, and the difference is a working account-enumeration oracle.

Password rules, all in `lib/password.js`: at least 8 characters, at most 200, at most **72
bytes** (bcrypt silently ignores anything past 72 bytes, so accepting it would mean accepting a
password that cannot be verified in full), at least one letter (Unicode-aware `\p{L}`) and one
digit. Validation runs on the raw string — passwords are never trimmed, because leading and
trailing spaces are part of the secret.

### 5.2 Any authenticated request

```js
// middleware/authenticate.js
export default function authenticate(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];              // 'tts_token'
  if (!token) return next(unauthorized('You must be signed in to do that.'));
  try {
    const { sub } = verifyToken(token);                   // jwt.verify — signature + exp
    if (!sub) throw new Error('token has no subject');
    req.userId = sub;                                     // the only thing routes trust
    next();
  } catch {
    next(unauthorized('Your session has expired. Please sign in again.'));
  }
}
```

It never queries the database — a signature check is enough to establish *who is asking*, and
routes that need the row load it themselves. `req.userId` then becomes the tenant key: every
`speeches` query has `AND user_id = ?` in it. `speech.routes.js` mounts the middleware with
`router.use(authenticate)` before any handler, so a new route is protected by default rather
than by remembering to add a guard.

### 5.3 Generating speech — the core flow

There is no standalone `/tts` endpoint. `POST /api/speeches` synthesises **and** persists, which
is what guarantees every clip appears in the history.

```
Studio.jsx handleSubmit
  → api.createSpeech({ text, voice, rate })          POST /api/speeches, cookie included
      → authenticate                                  req.userId
      → validate: text 1–5000 chars, title ≤120, voice ≤120, rate clamped to [0.5, 2]
      → getProvider()                                 from TTS_PROVIDER
      → provider.synthesize({ text, voice, rate })    → { audio: Buffer, contentType }
      → saveAudio(buffer, 'wav' | 'mp3')              → crypto.randomUUID() filename
      → createSpeech(...)                             INSERT (title, body, provider, voice,
                                                              rate, audio_path, mime_type,
                                                              byte_size, char_count)
         └── on failure: deleteAudio(filename), rethrow   ← no orphaned files
      → 201 { speech: toPublicSpeech(row) }
  ← Studio stashes the response in createdRef, calls addSpeech() to prepend it to the
    sidebar list, and navigates to /s/:id — which reads createdRef instead of re-fetching.
```

Three details worth volunteering:

- **The compensating delete.** The file is only reachable through its row, so if the INSERT
  fails the file is unlinked before the error propagates. This is a compensating action, not a
  transaction: a filesystem write cannot join a SQL transaction, so the code picks the failure
  mode it prefers — losing audio nobody can reach, rather than accumulating orphans.
- **Rate is clamped, not rejected**, on synthesis (`clampRate` pushes anything out of range to
  the nearest bound, and anything unparseable to 1) but **validated and rejected with 400** on
  `PATCH /api/profile`. A slider that sends 2.4 should still produce audio; a saved preference
  should be exactly what the user asked for or an error.
- **`title` is optional.** `deriveTitle()` takes the first line, collapses whitespace, caps it at
  60 characters with an ellipsis, and falls back to "Untitled speech".

### 5.4 Playing and downloading audio

The `<audio>` element points at `/api/speeches/:id/audio`, and the browser attaches the session
cookie automatically — that is the reason for a cookie rather than an `Authorization` header
(see the Q&A). The route:

1. `getSpeech(id, req.userId)` — `WHERE id = ? AND user_id = ?`. Someone else's id returns
   **404, not 403**, so the API never confirms that an id exists.
2. Builds the absolute path as `path.join(AUDIO_DIR, row.audio_path)` — **the filename comes from
   the row, never from the URL**, so there is no path-traversal surface at all.
3. `res.sendFile` with `acceptRanges: true`, the row's `mime_type`, its `byte_size` as
   `Content-Length`, and `Cache-Control: private, max-age=3600`. Range support is what makes
   seeking in the player work.

Everything else under `/api` is served with a global `Cache-Control: private, no-cache`. Express
puts an ETag on every JSON body; with no cache directive a heuristically-caching browser or a
shared proxy could serve one account's profile or history to another, or keep showing it after
logout. `no-cache` still lets the browser *store* the bytes but forces revalidation — and
revalidation re-runs `authenticate`. The public avatar mount is registered *before* that
middleware so it keeps its own `max-age=1h`.

### 5.5 Avatar upload — trust the bytes, not the label

Multer parses one file from the `avatar` field into memory with a 2 MB limit. `fileFilter`
checks the declared `Content-Type`, but that is only the client's part header, so the real
decision is `sniffImageType()` reading the magic bytes (PNG signature, JPEG `FF D8 FF`,
`RIFF….WEBP`). The stored extension is derived from the **sniffed** type.

That matters because avatars are the one thing served publicly by `express.static`: if the
extension came from the declared type, any signed-in user could park arbitrary bytes — phishing
HTML, an installer — at a stable URL on this origin. The new file is written first, the DB row is
updated, and only then is the old file deleted, so a failure never leaves a user with a broken
avatar. Oversized uploads map to **413**, other multer failures to **400**.

### 5.6 Theme — a two-layer persistence problem

The theme is the frontend's most interesting piece of state because it has three homes:

| Layer | Purpose |
| --- | --- |
| Inline script in `index.html` | Reads `localStorage['tts-theme']` and sets `data-theme` on `<html>` **before React mounts**, so a dark-mode user never sees a white flash. |
| `localStorage` | Pre-mount cache only. |
| `users.theme` column | **Authoritative.** It is what makes the choice follow you to another browser. |

`ThemeProvider` owns both halves: `setTheme`/`toggleTheme` apply locally and then PATCH the
account fire-and-forget (a failed sync must not reject inside an `onClick`; the message is
exposed as `themeSyncError`). On sign-in — and when a *different* account signs in in the same
browser, tracked with a `seededFor` ref — it adopts `user.theme` instead of whatever the previous
user left behind. `system` resolves through `matchMedia('(prefers-color-scheme: dark)')` and keeps
listening, so the app follows the OS live.

This is also why `AuthProvider` wraps `ThemeProvider` in `main.jsx`: the theme provider calls
`useAuth()`, so it must be inside it.

---

## 6. The provider abstraction (Strategy pattern)

Every engine is a module exporting exactly three things:

```js
export const name;                                  // 'local' | 'openai' | 'elevenlabs'
export async function listVoices();                 // -> [{ id, label, locale, gender }]
export async function synthesize({ text, voice, rate });  // -> { audio: Buffer, contentType }
```

`providers/index.js` picks one from `TTS_PROVIDER` and throws a 500 for an unknown value. Adding
a fourth engine means adding one file and one line in that registry — the routes, the serializers
and the entire UI are provider-agnostic, because the shape they consume is the shape every
provider is required to return.

Each provider absorbs its own quirks so callers never see them: OpenAI takes `speed` directly and
falls back to the `alloy` voice; ElevenLabs clamps speed to its supported 0.7–1.2 window and
needs a `voice_id`; the local Windows path converts the 0.5–2 multiplier into `System.Speech`'s
integer −10…10 rate, writes the text to a temp file (avoiding shell-quoting problems entirely,
since `execFile` is used with an argument array — no shell, so no command injection), and reads
back the WAV. Failures are normalised too: a missing binary becomes a 500 with an install hint, a
60-second timeout becomes **504**, and an upstream HTTP failure becomes **502**.

One design point worth mentioning: `getProvider()` failing is *not* fatal at boot. The server
logs it and starts anyway, so a typo in `TTS_PROVIDER` degrades synthesis rather than taking
accounts and history offline with it. `/api/health` reflects that by reporting
`provider: 'unknown'` instead of failing.

---

## 7. Code worth being able to talk through

**Error handling — one place, and it decides what the client may see.**

```js
// server.js (abridged)
app.use((err, req, res, _next) => {
  let status  = err.status || err.statusCode || 500;
  let message = err.message || '';
  // Echo only messages a route deliberately wrote for the client.
  let expose  = err instanceof HttpError || err.expose === true;

  if (err.code === 'LIMIT_FILE_SIZE') { status = 413; message = '…'; expose = true; }
  else if (err.name === 'MulterError') { status = 400; expose = true; }
  else if (err.type === 'entity.parse.failed') { status = 400; message = '…'; expose = true; }

  if (status >= 500) { console.error(err); expose = false; }   // log server-side, say nothing
  if (!expose || !message) message = GENERIC_MESSAGE[status] || 'Internal server error.';

  if (res.headersSent) return res.end();   // mid-stream failure: nothing left to negotiate
  res.status(status).json({ error: message });
});
```

The allow-list is the point. Errors thrown by the driver, `fs` or `serve-static` carry absolute
paths and SQL text — `serve-static`'s 404 for a missing avatar is an `ENOENT` whose message spells
out the install directory. Only `HttpError`s, which the code wrote on purpose, are echoed. Every
error response has the same shape, `{ "error": "…" }`, which is what lets the frontend have one
error path.

**The database wrapper — parameterised by construction.**

```js
// db/pool.js
const pool = mysql.createPool({ ...dbConfig, waitForConnections: true, connectionLimit: 10,
  queueLimit: 0, charset: 'utf8mb4_unicode_ci', timezone: 'Z',
  decimalNumbers: true, namedPlaceholders: true });

pool.on('connection', (c) => c.query(
  "SET SESSION sql_mode = 'STRICT_TRANS_TABLES,…', SESSION time_zone = '+00:00'"));

export async function query(sql, params) {
  const [rows] = await pool.execute(sql, params);   // execute() = prepared statement
  return rows;
}
```

Two subtleties to volunteer: `sql_mode` is pinned because XAMPP's default omits
`STRICT_TRANS_TABLES`, which would silently truncate an over-long bio instead of raising an
error; and `time_zone` is pinned to `+00:00` because mysql2's `timezone: 'Z'` *reads* TIMESTAMPs
as UTC while MariaDB's default session zone is `SYSTEM` — left unpinned, the two disagree and
every `createdAt` in the API is shifted by the host's UTC offset. That is a real bug this line
prevents, and it makes a good "tell me about something subtle you debugged" answer.

**Dynamic UPDATE without dynamic SQL.**

```js
const EDITABLE_COLUMNS = { displayName: 'display_name', fullName: 'full_name', bio: 'bio',
  phone: 'phone', location: 'location', defaultVoice: 'default_voice',
  defaultRate: 'default_rate', theme: 'theme' };

for (const [key, column] of Object.entries(EDITABLE_COLUMNS)) {
  if (!patch || !(key in patch)) continue;
  assignments.push(`${column} = ?`);     // column name from the map, value always a placeholder
  values.push(patch[key]);
}
```

The loop iterates over the **hard-coded map**, never over the request body, so a client cannot
name its own column (`{ "password_hash": "…" }` is simply ignored) and no user-supplied string
ever reaches the SQL string. This is the mass-assignment defence, and it is the answer to "how do
you build a partial update safely?"

**One fetch wrapper on the frontend.**

```js
async function request(path, options = {}) {
  const { json, ...init } = options;
  if (json !== undefined) {                                  // FormData must keep its own
    init.body = JSON.stringify(json);                         // Content-Type + boundary
    init.headers = { 'Content-Type': 'application/json', ...init.headers };
  }
  const response = await fetch(`${BASE}${path}`, { credentials: 'include', ...init });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try { const data = await response.json(); if (data?.error) message = data.error; } catch {}
    throw Object.assign(new Error(message), { status: response.status });
  }
  return response.status === 204 ? null : response.json();
}
```

`credentials: 'include'` in exactly one place; the server's message becomes `error.message` so
every form can render it directly; `.status` is attached so callers can branch — which is how
`getMe()` turns an expected 401 on boot into `null` instead of an error.

---

## 8. Security decisions, in the order they'd be asked about

| Concern | What the code does |
| --- | --- |
| Password storage | bcrypt cost 12, per-user salt embedded in the hash. No plaintext, no reusable digest, no salt column. |
| Session transport | JWT in an **httpOnly** cookie (`tts_token`), `sameSite: 'lax'`, `secure` from `COOKIE_SECURE`, `path: '/'`, `maxAge` derived from the *same* value as the token's `expiresIn` so they can never disagree. httpOnly means XSS cannot read it; `sameSite: lax` blocks cross-site POSTs, which is the CSRF defence given there is no separate CSRF token. |
| Secret quality | `lib/tokens.js` refuses to boot on a missing, short (<32 chars), low-variety (<8 distinct chars) or placeholder-looking `JWT_SECRET`. `.env.example` ships it **empty** on purpose — a template value that passes validation ends up signing real sessions. |
| SQL injection | `pool.execute()` with `?` placeholders everywhere; identifiers only ever come from hard-coded maps. |
| Account enumeration | Login returns one generic 401 for both unknown email and wrong password, and burns a real bcrypt comparison against a dummy hash so the timing matches. Signup's 409 is the deliberate exception — you cannot usefully tell someone the email is taken without telling them it is taken. |
| Horizontal privilege escalation | Every speech query filters on `user_id = req.userId`; a foreign id is **404**. |
| Path traversal | Filenames are server-generated UUIDs; stored names are validated against `/^[A-Za-z0-9._-]+$/` before any `unlink`; extensions are normalised to `[a-z0-9]{1,8}`; audio paths are built from the DB row, never the URL. |
| Upload abuse | 2 MB / 1 file limit, magic-byte sniffing, extension derived from real content, so the public avatar mount cannot host arbitrary bytes. |
| Command injection | `execFile` with an argument array (no shell), and the text is passed as a temp *file*, not an argument. |
| Information leakage | Error allow-list (§7); 500s are logged server-side and genericised; `toPublicUser` is the only user serializer and never includes `password_hash`. |
| Cache leakage | `private, no-cache` on every authenticated response; ETag revalidation re-runs auth. |
| Payload size | `express.json({ limit: '1mb' })`, plus a 5000-character cap on `text`. |

---

## 9. Deliberate trade-offs and known gaps

Naming these yourself reads as engineering judgement. Being caught not knowing them does not.

- **No refresh tokens / no revocation.** A 7-day JWT cannot be invalidated server-side; logout
  only clears the cookie. Fine for this scope; the fix is short-lived access tokens plus a
  refresh token, or a `sessions` table (which trades statelessness for a DB read per request).
- **No rate limiting.** Login is brute-forceable and synthesis is unmetered. `express-rate-limit`
  on `/api/auth/*` and a per-user quota on `POST /api/speeches` would be the first additions.
- **No `helmet`.** No HSTS, `X-Content-Type-Options` or CSP headers yet.
- **Synthesis is synchronous.** A long clip holds the request open, and the local provider spawns
  a PowerShell process per request with a 60-second timeout. The scalable shape is a job queue:
  return 202 with a job id, synthesise in a worker, notify when ready.
- **The `transaction()` helper is unused.** Every write is currently a single statement, so
  nothing needs it — but it exists, which is worth saying plainly rather than implying otherwise.
- **Local storage is single-node.** Two API instances behind a load balancer would not share
  `backend/storage/`; that becomes S3 or a shared volume, at which point audio would be served
  via short-lived signed URLs instead of a streaming route.
- **`GET /api/speeches` has no pagination.** It returns the user's whole history. The index
  supports keyset pagination on `(created_at, id)` when it is needed.
- **No automated tests.** The honest answer: manual testing plus `curl`. What I'd write first —
  unit tests on `validation`, `password` and `deriveTitle` (pure functions, no setup), then
  integration tests on the ownership rules, because a 404-vs-403 regression there is a data leak.
- **No email verification and no password reset.**
- **`decimalNumbers: true`** returns DECIMALs as JS numbers, which is exactly right for a 2-decimal
  rate and would be exactly wrong for money.

---

## 10. Interview Q&A

**Q1. Walk me through what happens when a user clicks "Generate speech".**
See §5.3 and narrate the trace end to end: cookie-authenticated POST → validation → provider →
file write with a UUID name → row insert pointing at the file → 201 with the serialised speech →
the client prepends it to the sidebar and navigates to `/s/:id`, reusing the POST response
instead of re-fetching. Finish with the compensating delete: if the insert fails, the file is
unlinked, because a file with no row is unreachable garbage.

**Q2. Why a cookie instead of localStorage for the JWT?**
Two reasons. Security: an httpOnly cookie is unreadable from JavaScript, so an XSS bug cannot
exfiltrate the session, whereas a token in localStorage is one `localStorage.getItem` away.
Functional: the `<audio src>` and the download link are plain browser requests — I cannot attach
an `Authorization` header to them. The cookie rides along automatically, which is what makes
authenticated audio streaming work with a one-line `<audio>` tag. The cost is CSRF exposure,
which `sameSite: 'lax'` addresses.

**Q3. Then how do you handle CSRF?**
`sameSite: 'lax'` — the browser withholds the cookie on cross-site POST/PATCH/DELETE, so a form
on another origin cannot act as the user. It still sends on top-level GET navigations, which is
why nothing state-changing is a GET. For a production deployment with real money on the line I'd
add a double-submit CSRF token, and `secure: true` (already switchable via `COOKIE_SECURE`) so
the cookie is HTTPS-only.

**Q4. Why bcrypt and not SHA-256?**
SHA-256 is designed to be fast, which is exactly wrong for passwords — a GPU does billions of
guesses a second. bcrypt is deliberately slow and its cost factor is tunable (12 here, roughly
0.2–0.4 s per hash), so an attacker with the database still faces an expensive offline attack. It
also generates a per-user salt and embeds it in the output, so identical passwords produce
different hashes and one rainbow table cannot cover two users. Argon2id is the modern preference
and the same interface would accept it — the trade-off was avoiding a native build dependency on
Windows.

**Q5. Why does login hash a password even when the email doesn't exist?**
Timing. Without it, "unknown email" returns in about a millisecond and "wrong password" takes as
long as a bcrypt comparison. That measurable difference is an account-enumeration oracle — an
attacker can harvest which addresses are registered. Comparing against a real cost-12 dummy hash
makes both paths cost the same.

**Q6. Someone requests another user's speech id. What happens, and why that status?**
404, not 403. Both refuse the request, but 403 confirms the row exists — that is a small
information leak that helps an attacker enumerate ids. Every query is scoped
`WHERE id = ? AND user_id = ?`, so from the API's point of view the row genuinely does not
exist for that user. The status code isn't a technicality; it's the difference between "no" and
"no, but it's there."

**Q7. Why store audio on disk instead of in the database?**
Files are typically hundreds of kilobytes. As BLOBs they bloat every backup, and any query that
touches the row drags the bytes through the buffer pool. On disk, the OS streams them and
`sendFile` handles range requests, which is what makes seeking work. The row stores only a bare
filename, resolved against the storage directory at read time — so the storage location can move
without a migration. The cost is that two stores can drift, which is why the code deletes the
file when the insert fails and deletes the file only after the row is gone.

**Q8. How do you stop a user reaching audio they don't own, given the files are just sitting on disk?**
Three layers. The path is built from `path.join(AUDIO_DIR, row.audio_path)` where the row was
already fetched with `AND user_id = ?`, so the filename never comes from the URL and traversal
is impossible by construction. The audio directory is never mounted as static — the only way in
is the authenticated route. And filenames are v4 UUIDs, so they are unguessable even if the
route were somehow bypassed. Avatars are the deliberate exception: they *are* public static, and
that is precisely why their bytes are magic-byte sniffed before being written.

**Q9. Explain the provider abstraction. Why bother?**
It's the Strategy pattern: three exports (`name`, `listVoices`, `synthesize`), one registry
keyed off `TTS_PROVIDER`. It bought three things. Development with no API key or internet, since
the default drives the OS speech engine. A swap between a free robotic voice and a paid natural
one as a config change, not a code change. And a hard boundary — every engine's quirks
(ElevenLabs' narrower 0.7–1.2 speed window, OpenAI's voice enum, Windows SAPI's −10…10 integer
rate) are absorbed inside its own module, so the routes and the React components never learn
which engine is running. Adding a fourth is one file plus one registry line.

**Q10. What does `authenticate` deliberately *not* do, and why?**
It doesn't hit the database. Verifying the signature is enough to establish the caller's
identity, so making every request pay a `SELECT` would be waste. Routes that need the row load
it themselves — `/auth/me` and the profile routes do, and they treat a missing row as a 401
("your session is no longer valid"), which covers the case of a deleted account holding a still-
valid token. The trade-off is that a token stays valid until it expires; that's the standard
stateless-JWT bargain.

**Q11. How do you build a partial update (`PATCH /api/profile`) without SQL injection or mass assignment?**
Iterate over a hard-coded `camelCase → snake_case` map, not over the request body. A key only
contributes `column = ?` to the SET clause if it appears in that map, and values are always bound
parameters. So a body containing `password_hash` or `id` is silently ignored, and no
user-supplied string ever reaches the SQL text. Each field is also validated for type and length
before it gets there — and `theme` against an explicit enum, because the column is an ENUM and an
invalid value would be a database error rather than a clean 400.

**Q12. Why doesn't your error handler just return `err.message`?**
Because most errors weren't written for the client. Driver errors carry SQL text and sometimes
credentials; `fs` and `serve-static` errors carry absolute filesystem paths — `serve-static`'s
404 for a missing avatar is an `ENOENT` that spells out the install directory. So the handler
allow-lists: it echoes the message only for `HttpError`, which the code created on purpose, or
`expose === true`. Everything else gets a generic message for its status, and anything ≥500 is
logged server-side and genericised unconditionally. Every response still has the same
`{ error }` shape, which is what lets the frontend have exactly one error path.

**Q13. Why `asyncRoute` if Express 5 already forwards rejected promises?**
Mostly explicitness and portability — the same handler behaves identically on Express 4, and the
wrapper makes it obvious at the call site that rejections are handled. It costs one function
call. If I were standardising on Express 5 only, I'd drop it.

**Q14. Why a connection pool, and why 10?**
Opening a TCP connection and authenticating per query would dominate the latency of a fast
query; the pool amortises that by reusing connections. Ten is a starting point matched to a
single Node process — the real constraint is the server's `max_connections` divided by the number
of app instances, and the right number comes from load testing. `waitForConnections: true` with
`queueLimit: 0` means a burst queues instead of erroring, which for this app is the better
failure mode. The `connection` event is where per-connection session settings get applied, which
matters because a pooled connection is reused and `SET SESSION` doesn't survive being handed to a
fresh connection.

**Q15. Your timestamps were off by hours at one point. What was going on?**
mysql2's `timezone: 'Z'` tells the driver to *interpret* TIMESTAMP values as UTC, but MariaDB's
default session `time_zone` is `SYSTEM`, so the server hands back local wall-clock time. The two
disagree and every `createdAt` in the API ends up shifted by the host's UTC offset. The fix is
pinning `SET SESSION time_zone = '+00:00'` on every pooled connection so both ends agree that
what crosses the wire is UTC. The same hook pins `sql_mode`, because XAMPP's default omits
`STRICT_TRANS_TABLES` — which would silently truncate an over-long bio instead of raising an
error.

**Q16. Why is `AuthProvider` outside `ThemeProvider`?**
Because `ThemeProvider` calls `useAuth()` — it seeds the theme from `user.theme` on sign-in and
PATCHes changes back to the account. A consumer must be inside its provider, so the dependency
dictates the nesting. If it were reversed, `useAuth()` would throw the "must be used inside an
`<AuthProvider>`" error those hooks deliberately raise instead of returning `undefined`.

**Q17. How does the theme avoid a flash of the wrong colour on load?**
React can't help — it hasn't mounted yet. A tiny blocking script in `index.html` reads
`localStorage['tts-theme']`, resolves `system` through `matchMedia`, and sets `data-theme` on
`<html>` before the first paint. `localStorage` is only a pre-mount cache, though; the account
row is authoritative, which is what makes the choice follow the user to a different browser. The
provider reconciles them: it adopts `user.theme` on sign-in (tracked with a `seededFor` ref so
switching accounts in one browser doesn't inherit the previous user's choice) and pushes every
local change back with a fire-and-forget PATCH — fire-and-forget because a failed sync must not
reject inside an `onClick`.

**Q18. Where does frontend state live, and why not Redux?**
Three tiers. Global and genuinely shared: session in `AuthContext`, theme in `ThemeContext`.
Feature-scoped: the speech list lives in `AppShell` — the sidebar renders it and the Studio
prepends to it, so it belongs to their nearest common ancestor and is passed down through
`Outlet` context. Everything else is local `useState` in the component that owns it. With two
pieces of truly global state, Redux would add a dependency, boilerplate and a concept to learn
for no benefit. I'd reach for a store when there is server-cache invalidation to manage across
many components — and at that point I'd reach for React Query, not Redux, because the problem is
caching, not state.

**Q19. Why no `window.confirm` for deleting a speech?**
Embedded, sandboxed and in-app browsers suppress native modals: the dialog never renders and
`confirm()` returns `false` immediately, so the delete button silently does nothing with no error
to debug. The row confirms in the DOM instead — the trash icon becomes "Delete?" with a tick and
a cross, focus moves to the tick, and `Escape` cancels. It also gives keyboard and screen-reader
users a real focusable control, and lets me show a "Deleting…" state, which a native dialog
cannot.

**Q20. What happens in dev when the SPA on :5173 calls the API on :5000? Isn't that CORS?**
In dev, no — Vite proxies `/api/*` to `localhost:5000`, so from the browser's point of view
there is exactly one origin and no preflight. The `cors` middleware is configured for
production, where the two are genuinely different origins: an explicit origin from `CORS_ORIGIN`
plus `credentials: true`, which is mandatory here because the session is a cookie and the
browser refuses to send credentials to a wildcard `*` origin.

**Q21. How is uniqueness of email enforced, and why does that matter?**
A `UNIQUE KEY` on the column, and the insert catches `ER_DUP_ENTRY` and converts it to 409. I
deliberately don't do a `SELECT` then `INSERT`: two simultaneous signups could both see "not
taken" and both proceed. Letting the constraint be the arbiter makes the race impossible. The
collation helps too — `utf8mb4_unicode_ci` is case-insensitive, so `Bob@x.com` and `bob@x.com`
collide, and the API lowercases on the way in as well.

**Q22. This works for one user. What breaks first at scale, and what would you change?**
Synthesis, because it's synchronous and CPU-bound: a long clip holds a request open and the local
provider spawns a process per call. That becomes a job queue — `POST /api/speeches` returns 202
with a job id, a worker synthesises, the client polls or gets pushed a notification. Second,
local disk stops working the moment there's more than one API instance, so storage moves to S3
and audio is served as short-lived signed URLs rather than through Node. Third, the unbounded
history query needs keyset pagination — the existing `(user_id, created_at)` index already
supports it. Then the operational gaps: rate limiting on auth and synthesis, a per-user quota,
`helmet`, structured logging, and a test suite starting with the ownership rules, because a
regression there is a data leak rather than a bug.

**Q23. What are you least happy with?**
No automated tests, and no revocation on sessions. The tests are the bigger gap: the ownership
checks are the security boundary of the whole app and they're currently guarded by nothing but
care. The pure functions — `validation`, `password`, `deriveTitle` — would be the cheap first
win, and integration tests on `/api/speeches/:id` with two accounts the valuable one.

---

## 11. Numbers and names cheat-sheet

| | |
| --- | --- |
| Ports | frontend **5173**, backend **5000**, MySQL/MariaDB **3307** in this config (XAMPP's MariaDB is pushed off 3306 when MySQL 8 holds it) |
| Cookie | `tts_token` — httpOnly, `sameSite: lax`, `secure` = `COOKIE_SECURE`, `maxAge` from `JWT_EXPIRES_IN` (**7d**) |
| JWT payload | `{ sub: userId }`, HS256, secret ≥ 32 chars and validated at boot |
| bcrypt | cost **12**; password 8–200 chars, ≤ **72 bytes**, ≥1 letter, ≥1 digit |
| Text limit | **5000** characters · title ≤ **120** · derived title ≤ **60** + ellipsis |
| Rate | **0.5–2.0**, default **1**, `DECIMAL(3,2)`, clamped on synthesis, rejected with 400 on profile save |
| Avatar | ≤ **2 MB**, 1 file, field name `avatar`, PNG/JPEG/WebP, magic-byte sniffed |
| JSON body limit | **1 MB** |
| Pool | `connectionLimit: 10`, `waitForConnections: true`, `queueLimit: 0` |
| Responsive breakpoint | **860px** — sidebar becomes an overlay below it |
| Status codes used | 200, 201, 204 · 400, 401, 404, 409, 413 · 500, 502, 504 |
| Commands | `npm run migrate` · `npm run dev` (both projects) · `npm run build` (frontend) |
| Key env vars | `TTS_PROVIDER`, `PORT`, `CORS_ORIGIN`, `DB_*`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `COOKIE_SECURE`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY` |

**Three sentences to have ready if you only get one question:** it's a React 19 + Express 5 +
MySQL app where one endpoint synthesises and persists audio in a single step so history can never
drift from what was generated; sessions are JWTs in httpOnly cookies, which is what lets the
`<audio>` tag stream authenticated audio with no client-side token handling; and the synthesis
engine sits behind a three-function interface, so the same code runs offline against the OS
speech engine or against a paid cloud voice by changing one environment variable.
