import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getMe,
  signup as apiSignup,
  login as apiLogin,
  logout as apiLogout,
} from '../lib/api.js';

const AuthContext = createContext(null);

/** Accept either the `{ user }` envelope or an already-unwrapped user object. */
function pickUser(payload) {
  return payload?.user ?? payload ?? null;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const current = pickUser(await getMe());
        if (active) setUser(current);
      } catch {
        // A 401 here just means nobody is signed in.
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const current = pickUser(await getMe());
      setUser(current);
      return current;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  // Errors propagate so the auth forms can render the server's message.
  const signup = useCallback(async (...args) => {
    const created = pickUser(await apiSignup(...args));
    setUser(created);
    return created;
  }, []);

  const login = useCallback(async (...args) => {
    const signedIn = pickUser(await apiLogin(...args));
    setUser(signedIn);
    return signedIn;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // Dropping the local session is what matters; the cookie expires regardless.
    }
    setUser(null);
  }, []);

  const updateUser = useCallback((next) => {
    const patch = pickUser(next);
    setUser((current) => (current ? { ...current, ...patch } : patch));
  }, []);

  const value = useMemo(
    () => ({ user, loading, signup, login, logout, updateUser, refresh }),
    [user, loading, signup, login, logout, updateUser, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth() must be used inside an <AuthProvider>.');
  return context;
}
