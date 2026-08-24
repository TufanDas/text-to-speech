import { useEffect, useRef, useState } from 'react';
import Spinner from './Spinner.jsx';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Compact relative age: 'just now', '5m ago', '2h ago', '3d ago', '2w ago', '4mo ago', '1y ago'. */
function relativeTime(value) {
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';

  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < MINUTE) return 'just now';
  if (seconds < HOUR) return `${Math.floor(seconds / MINUTE)}m ago`;
  if (seconds < DAY) return `${Math.floor(seconds / HOUR)}h ago`;

  const days = Math.floor(seconds / DAY);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function PencilIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 6h18" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 6V4a2 2 0 0 1 2-2 2 2 0 0 1 2 2v2" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export default function Sidebar({
  open,
  onClose,
  speeches = [],
  activeId,
  onSelect,
  onNew,
  onRename,
  onDelete,
  loading,
}) {
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  // Delete is confirmed inside the row, not with window.confirm: native modals are suppressed
  // in embedded/sandboxed browsers, where the dialog never appears and confirm() returns false
  // immediately — the button would silently do nothing.
  const [confirmingId, setConfirmingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const inputRef = useRef(null);
  const confirmRef = useRef(null);
  // Enter commits, then the input loses focus — guards the blur from committing twice.
  const busyRef = useRef(false);

  useEffect(() => {
    if (editingId) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingId]);

  // Put the keyboard on the confirm button so Escape/Enter act on the pending delete.
  useEffect(() => {
    if (confirmingId) confirmRef.current?.focus();
  }, [confirmingId]);

  // Closing the sidebar abandons any half-finished delete.
  useEffect(() => {
    if (!open) setConfirmingId(null);
  }, [open]);

  // Escape dismisses the innermost thing first: a pending delete, then the overlay itself.
  // The rename input stops propagation so it cancels editing instead.
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== 'Escape') return;
      if (confirmingId) {
        setConfirmingId(null);
        return;
      }
      if (open) onClose?.();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, confirmingId]);

  function startEditing(speech) {
    setConfirmingId(null);
    setEditingId(speech.id);
    setDraft(speech.title ?? '');
  }

  function cancelEditing() {
    setEditingId(null);
    setDraft('');
  }

  async function commitEditing(speech) {
    if (busyRef.current || editingId !== speech.id) return;

    const next = draft.trim();
    if (!next || next === speech.title) {
      cancelEditing();
      return;
    }

    busyRef.current = true;
    setSaving(true);
    try {
      await onRename?.(speech.id, next);
      cancelEditing();
    } catch {
      // The caller surfaces the failure; stay in edit mode so the value isn't lost.
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function confirmDelete(speech) {
    if (deletingId) return;

    setDeletingId(speech.id);
    try {
      // Awaited so a rejected delete cannot escape as an unhandled rejection; the caller
      // reports the message. On success the row unmounts.
      await onDelete?.(speech.id);
    } catch {
      // Leave the row in place — it is still on the server.
    } finally {
      setDeletingId(null);
      setConfirmingId(null);
    }
  }

  return (
    <>
      <button
        type="button"
        className="sidebar-backdrop"
        aria-label="Close speech history"
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        onClick={onClose}
      />

      <aside className="sidebar" id="speech-history" aria-label="Speech history">
        <div className="sidebar__header">
          <button type="button" className="button button--primary button--block" onClick={onNew}>
            <PlusIcon />
            New speech
          </button>
        </div>

        <div className="sidebar__list">
          {loading && <Spinner />}

          {!loading && speeches.length === 0 && (
            <div className="empty-state">
              <p className="empty-state__title">No speeches yet</p>
              <p className="empty-state__text">
                Generated speech appears here, so you can replay or download it any time.
              </p>
            </div>
          )}

          {!loading &&
            speeches.map((speech) => {
              const isEditing = editingId === speech.id;
              const isActive = speech.id === activeId;
              const isConfirming = confirmingId === speech.id;
              const isDeleting = deletingId === speech.id;

              return (
                <div
                  key={speech.id}
                  className={
                    'history-item' +
                    (isActive ? ' history-item--active' : '') +
                    (isConfirming ? ' history-item--confirming' : '')
                  }
                >
                  {isEditing ? (
                    <input
                      ref={inputRef}
                      className="history-item__input"
                      aria-label="Speech title"
                      value={draft}
                      maxLength={120}
                      disabled={saving}
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={() => commitEditing(speech)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitEditing(speech);
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          event.stopPropagation();
                          cancelEditing();
                        }
                      }}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        className="history-item__button"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => onSelect?.(speech.id)}
                      >
                        <span
                          className="history-item__title"
                          title={speech.title}
                          onDoubleClick={(event) => {
                            event.stopPropagation();
                            startEditing(speech);
                          }}
                        >
                          {speech.title}
                        </span>
                        <span className="history-item__meta">
                          {relativeTime(speech.createdAt)} · {Number(speech.charCount ?? 0).toLocaleString()} chars
                        </span>
                      </button>

                      <div className="history-item__actions">
                        {isConfirming ? (
                          <>
                            <span className="history-item__confirm" aria-hidden="true">
                              {isDeleting ? 'Deleting…' : 'Delete?'}
                            </span>
                            <button
                              ref={confirmRef}
                              type="button"
                              className="icon-button icon-button--danger"
                              aria-label={`Confirm deleting "${speech.title}"`}
                              disabled={isDeleting}
                              onClick={() => confirmDelete(speech)}
                            >
                              <CheckIcon />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label="Keep this speech"
                              disabled={isDeleting}
                              onClick={() => setConfirmingId(null)}
                            >
                              <CrossIcon />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Rename "${speech.title}"`}
                              onClick={() => startEditing(speech)}
                            >
                              <PencilIcon />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Delete "${speech.title}"`}
                              onClick={() => setConfirmingId(speech.id)}
                            >
                              <TrashIcon />
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
        </div>

        {!loading && speeches.length > 0 && (
          <div className="sidebar__footer">
            {speeches.length} {speeches.length === 1 ? 'speech' : 'speeches'}
          </div>
        )}
      </aside>
    </>
  );
}
