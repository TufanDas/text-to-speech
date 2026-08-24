import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import Avatar from './Avatar.jsx';

const THEME_LABELS = { light: 'Light', dark: 'Dark', system: 'System' };
const NEXT_THEME = { light: 'dark', dark: 'system', system: 'light' };

export default function ProfileMenu() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    function handlePointerDown(event) {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false);
    }

    function handleKeyDown(event) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!user) return null;

  async function handleLogout() {
    setOpen(false);
    try {
      await logout();
    } finally {
      navigate('/login');
    }
  }

  return (
    <div className="profile-menu" ref={wrapperRef}>
      <button
        type="button"
        ref={triggerRef}
        className="profile-menu__trigger"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <Avatar user={user} size="sm" />
      </button>

      {open && (
        <div className="profile-menu__dropdown" role="menu" aria-label="Account">
          <div className="profile-menu__header">
            <strong title={user.displayName}>{user.displayName}</strong>
            <span title={user.email}>{user.email}</span>
          </div>

          <div className="profile-menu__separator" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="profile-menu__item"
            onClick={() => {
              setOpen(false);
              navigate('/profile');
            }}
          >
            Profile
          </button>

          <button
            type="button"
            role="menuitem"
            className="profile-menu__item"
            onClick={() => {
              setOpen(false);
              setTheme(NEXT_THEME[theme] ?? 'light');
            }}
          >
            Appearance: {THEME_LABELS[theme] ?? 'System'}
          </button>

          <button type="button" role="menuitem" className="profile-menu__item" onClick={handleLogout}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
