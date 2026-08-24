import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigate,
} from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { deleteSpeech, listSpeeches, renameSpeech } from './lib/api.js';
import TopBar from './components/TopBar.jsx';
import Sidebar from './components/Sidebar.jsx';
import Spinner from './components/Spinner.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Studio from './pages/Studio.jsx';
import Profile from './pages/Profile.jsx';

// Matches the 860px breakpoint in styles.css, where the sidebar becomes an overlay.
const NARROW_QUERY = '(max-width: 859px)';

function isNarrowViewport() {
  return window.matchMedia(NARROW_QUERY).matches;
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <Spinner page />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) return <Spinner page />;
  if (user) return <Navigate to="/" replace />;
  return children;
}

function AppShell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const activeId = useMatch('/s/:id')?.params.id ?? null;

  // Start collapsed on phones so the studio is what you see first.
  const [sidebarOpen, setSidebarOpen] = useState(() => !isNarrowViewport());
  const [speeches, setSpeeches] = useState([]);
  const [loadingSpeeches, setLoadingSpeeches] = useState(true);
  // Failures from the sidebar's rename/delete, which have nowhere of their own to report.
  const [shellError, setShellError] = useState('');

  const userId = user?.id ?? null;

  useEffect(() => {
    setShellError('');
  }, [location.pathname]);

  const reloadSpeeches = useCallback(async () => {
    const data = await listSpeeches();
    const rows = data?.speeches ?? [];
    setSpeeches(rows);
    return rows;
  }, []);

  useEffect(() => {
    if (!userId) {
      setSpeeches([]);
      setLoadingSpeeches(false);
      return undefined;
    }

    let cancelled = false;
    setLoadingSpeeches(true);
    listSpeeches()
      .then((data) => {
        if (!cancelled) setSpeeches(data?.speeches ?? []);
      })
      .catch(() => {
        // The history is not worth an error banner; the studio reports its own failures.
      })
      .finally(() => {
        if (!cancelled) setLoadingSpeeches(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const addSpeech = useCallback((speech) => {
    setSpeeches((prev) => [speech, ...prev.filter((item) => item.id !== speech.id)]);
  }, []);

  function closeSidebarOnNarrow() {
    if (isNarrowViewport()) setSidebarOpen(false);
  }

  function handleNew() {
    navigate('/');
    closeSidebarOnNarrow();
  }

  function handleSelect(id) {
    navigate(`/s/${encodeURIComponent(id)}`);
    closeSidebarOnNarrow();
  }

  async function handleRename(id, title) {
    setShellError('');
    try {
      const data = await renameSpeech(id, title);
      const next = data?.speech?.title ?? title;
      setSpeeches((prev) => prev.map((item) => (item.id === id ? { ...item, title: next } : item)));
    } catch (err) {
      setShellError(err?.message || 'Could not rename that speech.');
      // Re-thrown so the sidebar stays in edit mode and the typed title is not lost.
      throw err;
    }
  }

  async function handleDelete(id) {
    setShellError('');
    try {
      await deleteSpeech(id);
    } catch (err) {
      setShellError(err?.message || 'Could not delete that speech.');
      throw err;
    }
    setSpeeches((prev) => prev.filter((item) => item.id !== id));
    if (id === activeId) navigate('/', { replace: true });
  }

  const outletContext = useMemo(
    () => ({ speeches, setSpeeches, reloadSpeeches, addSpeech }),
    [speeches, reloadSpeeches, addSpeech],
  );

  return (
    <div className={'app' + (sidebarOpen ? ' app--sidebar-open' : '')}>
      <TopBar sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((open) => !open)} />
      <div className="app__body">
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          speeches={speeches}
          activeId={activeId}
          loading={loadingSpeeches}
          onNew={handleNew}
          onSelect={handleSelect}
          onRename={handleRename}
          onDelete={handleDelete}
        />
        <main className="app__main">
          {shellError && (
            <div className="alert alert--error" role="alert">
              {shellError}
            </div>
          )}
          <Outlet context={outletContext} />
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <Login />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/signup"
        element={
          <PublicOnlyRoute>
            <Signup />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Studio />} />
        <Route path="s/:id" element={<Studio />} />
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
