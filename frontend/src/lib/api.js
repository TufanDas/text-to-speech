const BASE = '/api';

/**
 * Single fetch entry point. Sends the session cookie on every call, adds JSON headers
 * only when there is a JSON body (FormData must keep its own generated boundary),
 * and turns `{ error }` responses into an Error carrying `.status`.
 */
async function request(path, options = {}) {
  const { json, ...init } = options;

  if (json !== undefined) {
    init.body = JSON.stringify(json);
    init.headers = { 'Content-Type': 'application/json', ...init.headers };
  }

  const response = await fetch(`${BASE}${path}`, { credentials: 'include', ...init });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      if (data?.error) message = data.error;
    } catch {
      // Non-JSON body (proxy error page, empty response) — keep the generic message.
    }
    throw Object.assign(new Error(message), { status: response.status });
  }

  if (response.status === 204) return null;
  return response.json();
}

// --- Public -----------------------------------------------------------------

export function getHealth() {
  return request('/health');
}

export function getVoices() {
  return request('/voices');
}

// --- Auth -------------------------------------------------------------------

export function signup({ email, password, displayName }) {
  return request('/auth/signup', { method: 'POST', json: { email, password, displayName } });
}

export function login({ email, password }) {
  return request('/auth/login', { method: 'POST', json: { email, password } });
}

export function logout() {
  return request('/auth/logout', { method: 'POST' });
}

/** Resolves to null when nobody is signed in — called on boot, so a 401 is expected. */
export async function getMe() {
  try {
    return await request('/auth/me');
  } catch (err) {
    if (err.status === 401) return null;
    throw err;
  }
}

// --- Profile ----------------------------------------------------------------

export function updateProfile(patch) {
  return request('/profile', { method: 'PATCH', json: patch });
}

export function changePassword({ currentPassword, newPassword }) {
  return request('/profile/password', { method: 'PATCH', json: { currentPassword, newPassword } });
}

export function uploadAvatar(file) {
  const body = new FormData();
  body.append('avatar', file);
  return request('/profile/avatar', { method: 'POST', body });
}

export function deleteAvatar() {
  return request('/profile/avatar', { method: 'DELETE' });
}

// --- Speeches ---------------------------------------------------------------

export function listSpeeches() {
  return request('/speeches');
}

export function createSpeech({ text, voice, rate, title }) {
  return request('/speeches', { method: 'POST', json: { text, voice, rate, title } });
}

export function getSpeech(id) {
  return request(`/speeches/${encodeURIComponent(id)}`);
}

export function renameSpeech(id, title) {
  return request(`/speeches/${encodeURIComponent(id)}`, { method: 'PATCH', json: { title } });
}

export function deleteSpeech(id) {
  return request(`/speeches/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** URL for <audio src> / download links; the cookie rides along automatically. */
export function speechAudioUrl(id) {
  return `${BASE}/speeches/${encodeURIComponent(id)}/audio`;
}
