import { useEffect, useRef, useState } from 'react';
import {
  changePassword,
  deleteAvatar,
  getVoices,
  updateProfile,
  uploadAvatar,
} from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import Avatar from '../components/Avatar.jsx';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const BIO_MAX = 500;
const BIO_WARN_AT = BIO_MAX * 0.9;

const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

/** Profile responses are `{ user }`; tolerate a bare user object too. */
function userOf(response) {
  return response?.user ?? response;
}

function clampRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate)) return 1;
  return Math.min(2, Math.max(0.5, rate));
}

/** Reject what the server would reject anyway, before spending an upload on it. */
function validateImage(file) {
  if (!IMAGE_TYPES.includes(file.type)) return 'Choose a PNG, JPEG or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'That image is larger than 2 MB.';
  return null;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

export default function Profile() {
  const { user, updateUser } = useAuth();
  const { theme, setTheme, themeSyncError } = useTheme();

  const [voices, setVoices] = useState([]);
  const fileInputRef = useRef(null);

  // Photo
  const [preview, setPreview] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoDone, setPhotoDone] = useState('');

  // Personal details
  const [details, setDetails] = useState(() => ({
    displayName: user?.displayName ?? '',
    fullName: user?.fullName ?? '',
    phone: user?.phone ?? '',
    location: user?.location ?? '',
    bio: user?.bio ?? '',
  }));
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsDone, setDetailsDone] = useState('');

  // Preferences
  const [defaultVoice, setDefaultVoice] = useState(user?.defaultVoice ?? '');
  const [defaultRate, setDefaultRate] = useState(() => clampRate(user?.defaultRate));
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState('');
  const [prefsDone, setPrefsDone] = useState('');

  // Password
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmNewPassword: '',
  });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordDone, setPasswordDone] = useState('');

  useEffect(() => {
    let cancelled = false;
    getVoices()
      .then((data) => {
        if (!cancelled) setVoices(data?.voices ?? []);
      })
      .catch(() => {
        // The current value still shows; the select just has nothing to pick from.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Revoke the previous object URL whenever it is replaced or the page unmounts.
  useEffect(() => {
    if (!preview) return undefined;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  function setDetail(key, value) {
    setDetails((current) => ({ ...current, [key]: value }));
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // let the same file be picked again after a failure
    if (!file) return;

    setPhotoError('');
    setPhotoDone('');

    const problem = validateImage(file);
    if (problem) {
      setPhotoError(problem);
      return;
    }

    setPreview(URL.createObjectURL(file));
    setUploading(true);
    try {
      const result = await uploadAvatar(file);
      updateUser(userOf(result));
      setPhotoDone('Photo updated.');
    } catch (err) {
      setPhotoError(err.message || 'Could not upload that photo.');
    } finally {
      setPreview(null);
      setUploading(false);
    }
  }

  async function handleRemovePhoto() {
    setPhotoError('');
    setPhotoDone('');
    setRemoving(true);
    try {
      const result = await deleteAvatar();
      updateUser(userOf(result));
      setPhotoDone('Photo removed.');
    } catch (err) {
      setPhotoError(err.message || 'Could not remove the photo.');
    } finally {
      setRemoving(false);
    }
  }

  async function handleDetailsSubmit(event) {
    event.preventDefault();
    setDetailsError('');
    setDetailsDone('');
    setSavingDetails(true);
    try {
      const result = await updateProfile({
        displayName: details.displayName.trim(),
        fullName: details.fullName.trim() || null,
        phone: details.phone.trim() || null,
        location: details.location.trim() || null,
        bio: details.bio.trim() || null,
      });
      updateUser(userOf(result));
      setDetailsDone('Details saved.');
    } catch (err) {
      setDetailsError(err.message || 'Could not save your details.');
    } finally {
      setSavingDetails(false);
    }
  }

  // Applies locally and syncs to the account; ThemeProvider owns both halves and reports a
  // failed sync through themeSyncError.
  function handleThemeChange(event) {
    setPrefsError('');
    setPrefsDone('');
    setTheme(event.target.value);
  }

  async function handlePrefsSubmit(event) {
    event.preventDefault();
    setPrefsError('');
    setPrefsDone('');
    setSavingPrefs(true);
    try {
      const result = await updateProfile({
        defaultVoice: defaultVoice || null,
        defaultRate,
        theme,
      });
      updateUser(userOf(result));
      setPrefsDone('Preferences saved.');
    } catch (err) {
      setPrefsError(err.message || 'Could not save your preferences.');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordDone('');

    if (passwords.newPassword !== passwords.confirmNewPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword({
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      setPasswords({ currentPassword: '', newPassword: '', confirmNewPassword: '' });
      setPasswordDone('Password changed.');
    } catch (err) {
      setPasswordError(err.message || 'Could not change your password.');
    } finally {
      setSavingPassword(false);
    }
  }

  const shownUser = preview ? { ...user, avatarUrl: preview } : user;
  const memberSince = formatDate(user?.createdAt);
  const photoBusy = uploading || removing;

  return (
    <div className="profile-layout">
      <section className="profile-section">
        <div className="card__header">
          <h2 className="card__title">Photo</h2>
          <p className="card__subtitle">PNG, JPEG or WebP, up to 2 MB.</p>
        </div>

        <div className="profile-avatar-row">
          <Avatar user={shownUser} size="lg" />
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept={IMAGE_TYPES.join(',')}
              className="visually-hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="button button--sm"
              disabled={photoBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? 'Uploading…' : 'Upload photo'}
            </button>
            <button
              type="button"
              className="button button--ghost button--sm"
              disabled={photoBusy || !user?.avatarUrl}
              onClick={handleRemovePhoto}
            >
              {removing ? 'Removing…' : 'Remove photo'}
            </button>
          </div>
        </div>

        {photoError && (
          <div className="alert alert--error" role="alert">
            {photoError}
          </div>
        )}
        {photoDone && (
          <div className="alert alert--success" role="status">
            {photoDone}
          </div>
        )}

        <div className="field">
          <span className="field__label">Email</span>
          <p className="field__value">{user?.email}</p>
          {memberSince && <p className="field__hint">Member since {memberSince}</p>}
        </div>
      </section>

      <section className="profile-section">
        <div className="card__header">
          <h2 className="card__title">Personal details</h2>
          <p className="card__subtitle">How you appear inside the app.</p>
        </div>

        <form onSubmit={handleDetailsSubmit}>
          <label className="field">
            <span className="field__label">Display name</span>
            <input
              className="input"
              name="displayName"
              maxLength={80}
              value={details.displayName}
              onChange={(event) => setDetail('displayName', event.target.value)}
              required
            />
          </label>

          <label className="field">
            <span className="field__label">Full name</span>
            <input
              className="input"
              name="fullName"
              autoComplete="name"
              maxLength={120}
              value={details.fullName}
              onChange={(event) => setDetail('fullName', event.target.value)}
            />
          </label>

          <label className="field">
            <span className="field__label">Phone</span>
            <input
              className="input"
              name="phone"
              type="tel"
              autoComplete="tel"
              maxLength={30}
              value={details.phone}
              onChange={(event) => setDetail('phone', event.target.value)}
            />
          </label>

          <label className="field">
            <span className="field__label">Location</span>
            <input
              className="input"
              name="location"
              maxLength={120}
              value={details.location}
              onChange={(event) => setDetail('location', event.target.value)}
            />
          </label>

          <label className="field">
            <span className="field__label">Bio</span>
            <textarea
              className="textarea"
              name="bio"
              rows={4}
              maxLength={BIO_MAX}
              value={details.bio}
              onChange={(event) => setDetail('bio', event.target.value)}
            />
            <span className={'counter' + (details.bio.length > BIO_WARN_AT ? ' counter--warn' : '')}>
              {details.bio.length} / {BIO_MAX}
            </span>
          </label>

          {detailsError && (
            <div className="alert alert--error" role="alert">
              {detailsError}
            </div>
          )}
          {detailsDone && (
            <div className="alert alert--success" role="status">
              {detailsDone}
            </div>
          )}

          <button
            type="submit"
            className="button button--primary"
            disabled={savingDetails || !details.displayName.trim()}
          >
            {savingDetails ? 'Saving…' : 'Save details'}
          </button>
        </form>
      </section>

      <section className="profile-section">
        <div className="card__header">
          <h2 className="card__title">Preferences</h2>
          <p className="card__subtitle">The defaults every new speech starts from.</p>
        </div>

        <form onSubmit={handlePrefsSubmit}>
          <label className="field">
            <span className="field__label">Default voice</span>
            <select
              className="select"
              name="defaultVoice"
              value={defaultVoice}
              onChange={(event) => setDefaultVoice(event.target.value)}
            >
              <option value="">Automatic</option>
              {voices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.locale ? `${item.label} — ${item.locale}` : item.label}
                </option>
              ))}
              {defaultVoice && !voices.some((item) => item.id === defaultVoice) && (
                <option value={defaultVoice}>{defaultVoice} — unavailable</option>
              )}
            </select>
          </label>

          <label className="field">
            <span className="field__label">
              Default speed <span className="field__value">{defaultRate.toFixed(2)}×</span>
            </span>
            <input
              type="range"
              name="defaultRate"
              min="0.5"
              max="2"
              step="0.05"
              value={defaultRate}
              onChange={(event) => setDefaultRate(Number(event.target.value))}
            />
          </label>

          <label className="field">
            <span className="field__label">Theme</span>
            <select className="select" name="theme" value={theme} onChange={handleThemeChange}>
              {THEMES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          {(prefsError || themeSyncError) && (
            <div className="alert alert--error" role="alert">
              {prefsError || themeSyncError}
            </div>
          )}
          {prefsDone && (
            <div className="alert alert--success" role="status">
              {prefsDone}
            </div>
          )}

          <button type="submit" className="button button--primary" disabled={savingPrefs}>
            {savingPrefs ? 'Saving…' : 'Save preferences'}
          </button>
        </form>
      </section>

      <section className="profile-section">
        <div className="card__header">
          <h2 className="card__title">Password</h2>
          <p className="card__subtitle">Confirm the current one to choose a new one.</p>
        </div>

        <form onSubmit={handlePasswordSubmit}>
          <label className="field">
            <span className="field__label">Current password</span>
            <input
              className="input"
              type="password"
              name="currentPassword"
              autoComplete="current-password"
              value={passwords.currentPassword}
              onChange={(event) =>
                setPasswords((current) => ({ ...current, currentPassword: event.target.value }))
              }
              required
            />
          </label>

          <label className="field">
            <span className="field__label">New password</span>
            <input
              className="input"
              type="password"
              name="newPassword"
              autoComplete="new-password"
              value={passwords.newPassword}
              onChange={(event) =>
                setPasswords((current) => ({ ...current, newPassword: event.target.value }))
              }
              required
            />
          </label>

          <label className="field">
            <span className="field__label">Confirm new password</span>
            <input
              className="input"
              type="password"
              name="confirmNewPassword"
              autoComplete="new-password"
              value={passwords.confirmNewPassword}
              onChange={(event) =>
                setPasswords((current) => ({ ...current, confirmNewPassword: event.target.value }))
              }
              required
            />
          </label>

          {passwordError && (
            <div className="alert alert--error" role="alert">
              {passwordError}
            </div>
          )}
          {passwordDone && (
            <div className="alert alert--success" role="status">
              {passwordDone}
            </div>
          )}

          <button type="submit" className="button button--primary" disabled={savingPassword}>
            {savingPassword ? 'Saving…' : 'Change password'}
          </button>
        </form>
      </section>
    </div>
  );
}
