import { useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { createSpeech, getSpeech, getVoices, speechAudioUrl } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Spinner from '../components/Spinner.jsx';

const MAX_CHARS = 5000;
const WARN_AT = MAX_CHARS * 0.9;

function clampRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate)) return 1;
  return Math.min(2, Math.max(0.5, rate));
}

function preferredVoice(voices, defaultVoice) {
  if (!voices.length) return '';
  return voices.some((item) => item.id === defaultVoice) ? defaultVoice : voices[0].id;
}

function voiceLabel(voices, id) {
  const found = voices.find((item) => item.id === id);
  if (!found) return id || 'Default voice';
  return found.locale ? `${found.label} (${found.locale})` : found.label;
}

function extensionFor(mimeType) {
  const subtype = (mimeType || '').split('/')[1] || '';
  if (subtype.startsWith('mpeg') || subtype === 'mp3') return 'mp3';
  return subtype.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
}

/** Turn the title into a safe, recognisable filename for the download link. */
function downloadName(speech) {
  const slug = (speech?.title || 'speech')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'speech'}.${extensionFor(speech?.mimeType)}`;
}

function formatDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

export default function Studio() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addSpeech } = useOutletContext();

  const [voices, setVoices] = useState([]);
  const [voicesReady, setVoicesReady] = useState(false);
  const [text, setText] = useState('');
  const [voice, setVoice] = useState('');
  const [rate, setRate] = useState(() => clampRate(user?.defaultRate));
  const [speech, setSpeech] = useState(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const audioRef = useRef(null);
  // The POST response is the same payload GET would return, so skip the extra round trip.
  const createdRef = useRef(null);
  // Id whose audio should start on its own, set only right after a generate click.
  const autoplayRef = useRef(null);
  const voicesRef = useRef([]);

  const defaultRate = clampRate(user?.defaultRate);
  const defaultVoice = user?.defaultVoice ?? '';

  useEffect(() => {
    let cancelled = false;
    getVoices()
      .then((data) => {
        if (cancelled) return;
        const list = data?.voices ?? [];
        voicesRef.current = list;
        setVoices(list);
      })
      .catch(() => {
        // Without a list the server still falls back to its own default voice.
      })
      .finally(() => {
        if (!cancelled) setVoicesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fill the selection once the list arrives, without overriding a loaded speech's voice.
  useEffect(() => {
    if (!voices.length) return;
    setVoice((current) => current || preferredVoice(voices, defaultVoice));
  }, [voices, defaultVoice]);

  // No id: a blank composer that starts from the account defaults.
  useEffect(() => {
    if (id) return;
    setSpeech(null);
    setText('');
    setError('');
    setLoading(false);
    setRate(defaultRate);
    setVoice(preferredVoice(voicesRef.current, defaultVoice));
  }, [id, defaultRate, defaultVoice]);

  useEffect(() => {
    if (!id) return undefined;

    if (createdRef.current?.id === id) {
      const created = createdRef.current;
      createdRef.current = null;
      setSpeech(created);
      setText(created.text ?? '');
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    getSpeech(id)
      .then((data) => {
        if (cancelled) return;
        const found = data?.speech ?? data;
        setSpeech(found);
        setText(found?.text ?? '');
        if (found?.voice) setVoice(found.voice);
        if (found?.rate != null) setRate(clampRate(found.rate));
      })
      .catch((err) => {
        if (cancelled) return;
        setSpeech(null);
        setError(err.message || 'Could not load that speech.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!speech?.id || autoplayRef.current !== speech.id) return;
    autoplayRef.current = null;
    audioRef.current?.play?.().catch(() => {
      // Autoplay can still be blocked; the controls are right there.
    });
  }, [speech?.id]);

  const trimmed = text.trim();
  const busy = submitting || loading;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || busy) return;

    setError('');
    setSubmitting(true);
    try {
      const data = await createSpeech({ text: trimmed, voice: voice || undefined, rate });
      const created = data?.speech ?? data;
      createdRef.current = created;
      autoplayRef.current = created.id;
      addSpeech(created);
      navigate(`/s/${encodeURIComponent(created.id)}`);
    } catch (err) {
      setError(err.message || 'Could not generate speech.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <Spinner page label="Loading speech" />;

  const metaParts = speech
    ? [
        voiceLabel(voices, speech.voice),
        `${clampRate(speech.rate).toFixed(2)}× speed`,
        speech.byteSize ? `${Math.max(1, Math.round(speech.byteSize / 1024)).toLocaleString()} KB` : null,
        formatDateTime(speech.createdAt),
      ].filter(Boolean)
    : [];

  return (
    <div className="card">
      <div className="card__header">
        <h1 className="card__title">{speech ? speech.title : 'New speech'}</h1>
        <p className="card__subtitle">
          {speech
            ? 'Play it back, download the audio, or edit the text to generate a new version.'
            : 'Paste up to 5,000 characters, pick a voice and a speed, then generate the audio.'}
        </p>
      </div>

      <div className="card__body">
        <form className="composer" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field__label">Text</span>
            <textarea
              className="textarea"
              name="text"
              rows={10}
              maxLength={MAX_CHARS}
              placeholder="Once upon a time…"
              value={text}
              onChange={(event) => setText(event.target.value)}
              autoFocus={!speech}
            />
            <span className={'counter' + (text.length > WARN_AT ? ' counter--warn' : '')}>
              {text.length.toLocaleString()} / {MAX_CHARS.toLocaleString()}
            </span>
          </label>

          <div className="composer__controls">
            <label className="field">
              <span className="field__label">Voice</span>
              <select
                className="select"
                name="voice"
                value={voice}
                disabled={!voices.length}
                onChange={(event) => setVoice(event.target.value)}
              >
                {!voices.length && (
                  <option value="">{voicesReady ? 'No voices available' : 'Loading voices…'}</option>
                )}
                {voices.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.locale ? `${item.label} — ${item.locale}` : item.label}
                  </option>
                ))}
                {voice && voices.length > 0 && !voices.some((item) => item.id === voice) && (
                  <option value={voice}>{voice} — unavailable</option>
                )}
              </select>
            </label>

            <label className="field">
              <span className="field__label">
                Speed <span className="field__value">{rate.toFixed(2)}×</span>
              </span>
              <input
                type="range"
                name="rate"
                min="0.5"
                max="2"
                step="0.05"
                value={rate}
                onChange={(event) => setRate(Number(event.target.value))}
              />
            </label>
          </div>

          {error && (
            <div className="alert alert--error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="button button--primary" disabled={!trimmed || busy}>
            {submitting ? 'Generating…' : 'Generate speech'}
          </button>
        </form>

        {speech?.audioUrl && (
          <>
            <div className="player">
              <audio
                key={speech.id}
                ref={audioRef}
                className="player__audio"
                controls
                src={speechAudioUrl(speech.id)}
              />
              <a
                className="player__download"
                href={speechAudioUrl(speech.id)}
                download={downloadName(speech)}
              >
                Download audio
              </a>
            </div>
            <p className="speech-meta">{metaParts.join(' · ')}</p>
          </>
        )}
      </div>
    </div>
  );
}
