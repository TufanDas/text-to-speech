import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext.jsx';
import { updateProfile } from '../lib/api.js';

const STORAGE_KEY = 'tts-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
const CHOICES = ['light', 'dark', 'system'];

const ThemeContext = createContext(null);

function readStoredChoice() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (CHOICES.includes(stored)) return stored;
  } catch {
    // Storage can be blocked (private mode, cookie settings). Fall back to the OS.
  }
  return 'system';
}

function systemPrefersDark() {
  return window.matchMedia?.(DARK_QUERY).matches ?? false;
}

export function ThemeProvider({ children }) {
  const { user, updateUser } = useAuth();
  const [theme, setThemeState] = useState(readStoredChoice);
  const [prefersDark, setPrefersDark] = useState(systemPrefersDark);
  const [themeSyncError, setThemeSyncError] = useState('');

  const userId = user?.id ?? null;
  const accountTheme = user?.theme ?? null;

  // Keep following the OS while the choice stays 'system'.
  useEffect(() => {
    const media = window.matchMedia?.(DARK_QUERY);
    if (!media) return undefined;
    const onChange = (event) => setPrefersDark(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  // localStorage is the pre-mount cache that index.html reads to avoid a flash of the wrong
  // theme; the account row is what actually carries the choice between browsers.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Not persisting is survivable — the choice just won't outlive the tab.
    }
  }, [theme]);

  // Every local change is pushed to the account below, so the account is authoritative: on
  // sign-in — and when switching accounts in the same browser — adopt its stored choice rather
  // than whatever the previous user left behind in localStorage.
  const seededFor = useRef(null);
  useEffect(() => {
    if (!userId) {
      seededFor.current = null;
      return;
    }
    if (seededFor.current === userId) return;
    seededFor.current = userId;
    setThemeSyncError('');
    if (CHOICES.includes(accountTheme)) setThemeState(accountTheme);
  }, [userId, accountTheme]);

  // Fire-and-forget: the theme has already been applied locally, so a failed sync must not
  // reject into an onClick handler. The message is exposed for pages that want to show it.
  const persist = useCallback(
    (next) => {
      if (!userId) return;
      setThemeSyncError('');
      updateProfile({ theme: next })
        .then((result) => updateUser?.(result))
        .catch((err) => setThemeSyncError(err?.message || 'Could not save the theme.'));
    },
    [userId, updateUser],
  );

  const setTheme = useCallback(
    (next) => {
      const choice = CHOICES.includes(next) ? next : 'system';
      setThemeState(choice);
      persist(choice);
    },
    [persist],
  );

  // Flip against what is actually on screen, so the first click out of 'system'
  // moves away from the current appearance instead of re-selecting it.
  const toggleTheme = useCallback(() => {
    const choice = resolvedTheme === 'dark' ? 'light' : 'dark';
    setThemeState(choice);
    persist(choice);
  }, [resolvedTheme, persist]);

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme, toggleTheme, themeSyncError }),
    [theme, resolvedTheme, setTheme, toggleTheme, themeSyncError],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme() must be used inside a <ThemeProvider>.');
  return context;
}
