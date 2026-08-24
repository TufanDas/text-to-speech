import { Link } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext.jsx';
import ProfileMenu from './ProfileMenu.jsx';

const APP_NAME = 'Speech Studio';

const ICON_PROPS = {
  'aria-hidden': 'true',
  viewBox: '0 0 24 24',
  width: '20',
  height: '20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: '2',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

function MenuIcon() {
  return (
    <svg {...ICON_PROPS}>
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="17" x2="20" y2="17" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}

export default function TopBar({ onToggleSidebar, sidebarOpen }) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <header className="topbar">
      <div className="topbar__left">
        <button
          type="button"
          className={sidebarOpen ? 'icon-button icon-button--active' : 'icon-button'}
          aria-label="Toggle speech history"
          aria-expanded={sidebarOpen}
          aria-controls="speech-history"
          onClick={onToggleSidebar}
        >
          <MenuIcon />
        </button>
        <Link className="topbar__brand" to="/">
          {APP_NAME}
        </Link>
      </div>

      <div className="topbar__right">
        <button
          type="button"
          className="icon-button"
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={toggleTheme}
        >
          {isDark ? <SunIcon /> : <MoonIcon />}
        </button>
        <ProfileMenu />
      </div>
    </header>
  );
}
