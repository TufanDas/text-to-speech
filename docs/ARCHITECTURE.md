# Architecture & contract

The authoritative contract for `text_to_speech`. Anything implementing a piece of this app
must match the names and shapes below exactly.

Stack: **MariaDB 10.4** (XAMPP, port 3307) · **Express 5** (port 5000) · **React 19 + Vite 7**
(port 5173, proxies `/api` → 5000). All JavaScript is **ESM** (`import`/`export`), no TypeScript.

---

## 1. Database

Defined in [`backend/src/db/schema.sql`](../backend/src/db/schema.sql), applied with `npm run migrate`.

**`users`** — `id` CHAR(36) PK · `email` UNIQUE · `password_hash` · `display_name` ·
`full_name` · `bio` · `phone` · `location` · `avatar_path` · `default_voice` ·
`default_rate` DECIMAL(3,2) · `theme` ENUM('light','dark','system') · `created_at` · `updated_at`

**`speeches`** — `id` CHAR(36) PK · `user_id` FK→users ON DELETE CASCADE · `title` ·
`body` TEXT · `provider` · `voice` · `rate` DECIMAL(3,2) · `audio_path` · `mime_type` ·
`byte_size` · `char_count` · `created_at` · `updated_at`

Notes that constrain implementation:

- MariaDB 10.4 has **no native UUID type and no `INSERT ... RETURNING`**. Generate ids in Node
  with `crypto.randomUUID()` and `INSERT` them explicitly. Never rely on `insertId`.
- The audio column stores a **bare filename**, not a full path. Resolve it against the storage dir.
- DB columns are `snake_case`. Everything crossing the HTTP boundary is `camelCase`.

Access it only through [`backend/src/db/pool.js`](../backend/src/db/pool.js), which exports
`query(sql, params)`, `queryOne(sql, params)`, `transaction(fn)`, `assertConnection()` and a
default pool. **Always** use `?` placeholders — never string-concatenate values into SQL.

---

## 2. Shared backend modules

These signatures are fixed; modules depend on each other through them.

```js
// src/lib/password.js
export async function hashPassword(plain)              // -> string (bcrypt, cost 12, salt embedded)
export async function verifyPassword(plain, hash)      // -> boolean
export function validatePasswordStrength(plain)        // -> string | null  (null = OK)

// src/lib/tokens.js
export function signToken(userId)                      // -> JWT string
export function verifyToken(token)                     // -> { sub: userId } ; throws when invalid
export const COOKIE_NAME = 'tts_token'
export function cookieOptions()                        // -> options object for res.cookie

// src/lib/http.js
export class HttpError extends Error {}                // new HttpError(status, message)
export function badRequest(message)                    // -> HttpError(400, message)
export function unauthorized(message)                  // -> HttpError(401, message)
export function forbidden(message)                     // -> HttpError(403, message)
export function notFound(message)                      // -> HttpError(404, message)
export function conflict(message)                      // -> HttpError(409, message)
export function asyncRoute(handler)                    // wraps async handler, forwards errors to next()

// src/lib/storage.js
export const STORAGE_ROOT                              // <backend>/storage
export const AUDIO_DIR                                 // <backend>/storage/audio
export const AVATAR_DIR                                // <backend>/storage/avatars
export async function ensureStorageDirs()              // mkdir -p, called once at boot
export async function saveAudio(buffer, extension)     // -> filename  (crypto UUID name)
export async function deleteAudio(filename)            // best-effort, never throws
export async function deleteAvatar(filename)           // best-effort, never throws

// src/lib/validation.js
export function requireString(value, field, { min, max, trim }) // -> string ; throws HttpError(400)
export function optionalString(value, field, { max })            // -> string | null
export function normalizeEmail(value)                            // -> lowercased, trimmed; throws if not an email
export function clampRate(value)                                 // -> number in [0.5, 2], default 1

// src/middleware/authenticate.js
export default function authenticate(req, res, next)   // sets req.userId ; 401 when no/bad cookie
```

`src/middleware/upload.js` exports a configured **multer** instance as default:
memory storage, `limits.fileSize = 2 * 1024 * 1024`, and a `fileFilter` accepting only
`image/png`, `image/jpeg`, `image/webp`. Single field name: **`avatar`**.

It also exports `sniffImageType(buffer)` -> `'image/png' | 'image/jpeg' | 'image/webp' | null`.
`file.mimetype` is only the client's part header, so it decides nothing: the avatar route rejects
anything `sniffImageType` does not recognise and derives the stored extension from the **sniffed**
type. That keeps the extension — and therefore the `Content-Type` `express.static` serves — an
accurate description of the bytes, so the public avatar mount cannot be used to host arbitrary
content on this origin. Oversized uploads are **413**, other multer failures **400**.

---

## 3. Serializers

Exactly these keys, in this order. `toPublicUser` must **never** leak `password_hash`.

```js
// src/services/user.service.js
toPublicUser(row) => {
  id, email, displayName, fullName, bio, phone, location,
  avatarUrl,      // `/api/uploads/avatars/${avatar_path}` or null
  defaultVoice, defaultRate, theme, createdAt
}

// src/services/speech.service.js
toPublicSpeech(row) => {
  id, title, text,      // `text` is the API name for the `body` column
  provider, voice, rate,
  audioUrl,             // `/api/speeches/${id}/audio` or null
  mimeType, byteSize, charCount, createdAt, updatedAt
}
```

List responses omit nothing — the sidebar uses `title`, `createdAt` and `charCount`.

---

## 4. HTTP API

Every error response is `{ "error": "human readable message" }`. Auth is a JWT in an
**httpOnly cookie** named `tts_token`; the frontend never reads it and always sends
`credentials: 'include'`.

| Method | Path | Auth | Body / notes | Success |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | – | – | `200 {status, provider}` |
| GET | `/api/voices` | – | – | `200 {provider, voices[]}` |
| POST | `/api/auth/signup` | – | `{email, password, displayName}` | `201 {user}` + cookie |
| POST | `/api/auth/login` | – | `{email, password}` | `200 {user}` + cookie |
| POST | `/api/auth/logout` | – | – | `204`, clears cookie |
| GET | `/api/auth/me` | ✔ | – | `200 {user}` |
| PATCH | `/api/profile` | ✔ | any of `{displayName, fullName, bio, phone, location, defaultVoice, defaultRate, theme}` | `200 {user}` |
| PATCH | `/api/profile/password` | ✔ | `{currentPassword, newPassword}` | `204` |
| POST | `/api/profile/avatar` | ✔ | multipart, field `avatar` | `200 {user}` |
| DELETE | `/api/profile/avatar` | ✔ | – | `200 {user}` |
| GET | `/api/speeches` | ✔ | – | `200 {speeches[]}` newest first |
| POST | `/api/speeches` | ✔ | `{text, voice?, rate?, title?}` | `201 {speech}` |
| GET | `/api/speeches/:id` | ✔ | – | `200 {speech}` |
| PATCH | `/api/speeches/:id` | ✔ | `{title}` | `200 {speech}` |
| DELETE | `/api/speeches/:id` | ✔ | – | `204` |
| GET | `/api/speeches/:id/audio` | ✔ | – | `200` audio bytes |

Rules:

- `POST /api/speeches` **synthesises and persists in one step** — it is the only way audio is
  created. There is no standalone `POST /api/tts` any more. Auto-derive `title` from the first
  ~60 characters of `text` when the client sends none.
- `text` is required, max **5000** characters. `rate` is a number in **[0.5, 2]**, default 1.
- Ownership: every `/api/speeches/:id*` route must filter by `user_id = req.userId`. A row
  belonging to someone else must return **404** (not 403 — do not leak that the id exists).
- `GET /api/speeches/:id/audio` resolves the filename from the DB row. Never build a path from
  user input.
- Signup with an existing email returns **409**. Login failures return **401** with a generic
  message — never reveal whether the email exists.
- Avatars are served by `express.static` at `/api/uploads/avatars`. Filenames are random UUIDs.
- The error handler in `server.js` echoes `err.message` **only** when the error is an `HttpError`
  or sets `expose === true`; anything else gets a generic message for its status. Errors from the
  driver, `fs` and `serve-static` carry absolute paths and SQL text — serve-static's 404 for a
  missing avatar is an `ENOENT` that spells out the install directory.
- `JWT_SECRET` is validated at boot in `lib/tokens.js`: the process refuses to start on a missing,
  short (< 32 chars), low-variety or placeholder-looking secret. `.env.example` therefore ships it
  **empty** — a template value that passes validation ends up signing real sessions.
- `db/pool.js` pins `sql_mode` *and* `time_zone = '+00:00'` per connection. mysql2's
  `timezone: 'Z'` reads TIMESTAMPs as UTC, but MariaDB's default session zone is `SYSTEM`; left
  unpinned the two disagree and every `createdAt` is shifted by the host's UTC offset.

---

## 5. Frontend

### Files and ownership

```
src/
├── main.jsx                  BrowserRouter > AuthProvider > ThemeProvider, imports styles.css
├── App.jsx                   <Routes>, AppShell layout, ProtectedRoute / PublicOnlyRoute
├── lib/api.js                every fetch call, credentials:'include'
├── context/ThemeContext.jsx  useTheme() -> {theme, resolvedTheme, setTheme, toggleTheme, themeSyncError}
├── context/AuthContext.jsx   useAuth() -> {user, loading, signup, login, logout, updateUser}
├── components/
│   ├── TopBar.jsx            hamburger (left) · brand · theme toggle + ProfileMenu (right)
│   ├── ProfileMenu.jsx       avatar button -> dropdown: Profile, Toggle theme, Log out
│   ├── Sidebar.jsx           "New speech" + history list, inline-editable titles,
│   │                         inline delete confirmation
│   ├── Avatar.jsx            <Avatar user={} size="sm|md|lg" /> photo or initials fallback
│   └── Spinner.jsx
├── pages/
│   ├── Login.jsx  Signup.jsx  Studio.jsx  Profile.jsx
└── styles.css                design system, both themes
```

### Routes

`/login`, `/signup` (redirect to `/` when already signed in) · `/` Studio ·
`/s/:id` Studio with that speech loaded · `/profile` · `*` → redirect to `/`.
Protected routes render a spinner while `auth.loading`, then redirect to `/login`.

### Theming

`ThemeProvider` writes `data-theme="light" | "dark"` on `document.documentElement`, caches the
raw choice (`light`/`dark`/`system`) in `localStorage` under **`tts-theme`** so `index.html` can
apply it before React mounts, and resolves `system` via
`matchMedia('(prefers-color-scheme: dark)')` including live changes.

The **account row is authoritative**. `ThemeProvider` owns both halves of persistence:
`setTheme`/`toggleTheme` apply locally and then PATCH `theme` to the server, and on sign-in (or
when a different account signs in in the same browser) the provider adopts `user.theme` instead
of whatever the previous user left in `localStorage`. Callers must not PATCH `theme` themselves.
Because a failed sync must not reject into an `onClick`, the PATCH is fire-and-forget and its
message is exposed as `themeSyncError` for pages that want to show it.

This is why **`AuthProvider` wraps `ThemeProvider`** in `main.jsx` — the theme provider calls
`useAuth()`.

### Confirmations

**No `window.confirm`, `window.alert` or `window.prompt` anywhere.** Embedded, sandboxed and
in-app browsers suppress native modals: the dialog never renders and `confirm()` returns `false`
immediately, so a button guarded by it silently does nothing with no error to debug. Destructive
actions confirm **in the DOM** instead. Deleting a speech arms the row (`.history-item--confirming`
+ a `Delete?` label, tick to commit and cross to cancel, focus moved to the tick, `Escape`
cancels), and only the second click calls the API.

`Escape` in the sidebar dismisses the innermost thing first: a pending delete, then the overlay.

### CSS contract

`styles.css` defines tokens on `:root` and overrides them under `[data-theme='dark']`.
**Both themes must define every token** — components reference only tokens, never raw colours.

Tokens: `--bg` `--bg-elevated` `--surface` `--surface-hover` `--border` `--border-strong`
`--text` `--text-muted` `--text-subtle` `--accent` `--accent-hover` `--accent-contrast`
`--danger` `--danger-bg` `--success` `--success-bg` `--radius-sm` `--radius-md` `--radius-lg`
`--shadow-sm` `--shadow-md` `--shadow-lg` `--topbar-height` `--sidebar-width`

Class names (components use exactly these):

```
.app .app__body .app__main .app--sidebar-open
.topbar .topbar__left .topbar__right .topbar__brand
.icon-button .icon-button--active .icon-button--danger
.profile-menu .profile-menu__trigger .profile-menu__dropdown .profile-menu__item
  .profile-menu__header .profile-menu__separator
.sidebar .sidebar__header .sidebar__list .sidebar__footer .sidebar-backdrop
.history-item .history-item--active .history-item--confirming .history-item__button
  .history-item__title .history-item__meta .history-item__actions .history-item__confirm
  .history-item__input
.avatar .avatar--sm .avatar--md .avatar--lg .avatar__image .avatar__initials
.card .card__header .card__title .card__subtitle .card__body
.field .field__label .field__value .field__hint .input .select .textarea .counter .counter--warn
.button .button--primary .button--ghost .button--danger .button--block .button--sm
.alert .alert--error .alert--success
.player .player__audio .player__download
.composer .composer__controls
.speech-meta
.auth-page .auth-card .auth-card__title .auth-card__subtitle .auth-card__switch
.profile-layout .profile-section .profile-avatar-row
.empty-state .empty-state__title .empty-state__text
.spinner .spinner--page
.badge .visually-hidden
```

Responsive: below **860px** the sidebar becomes an overlay (`position: fixed`, translated
off-canvas) with `.sidebar-backdrop` behind it; above that it is a static grid column that
collapses to width 0 when closed. Every interactive control needs a visible `:focus-visible`
ring, and icon-only buttons need `aria-label`.
