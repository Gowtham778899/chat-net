// Light / dark switch. Saves the choice and sets <html data-mode>, which swaps the colours in styles/tokens.css.
import { useEffect, useState } from 'react';

const KEY = 'chatnet_mode';

export function readMode() {
  // Light is the default look; dark only when the user picked it
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

// Sets <html data-mode="..."> and the browser bar colour. Called once before the app renders, so there is no flash.
export function applyMode(mode) {
  const root = document.documentElement;
  root.dataset.mode = mode;
  root.style.colorScheme = mode;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', mode === 'light' ? '#efedf8' : '#0e0d15'));
}

export default function ThemeToggle({ className = '' }) {
  const [mode, setMode] = useState(readMode);

  useEffect(() => {
    applyMode(mode);
    try { localStorage.setItem(KEY, mode); } catch { /* private mode: still switches for this visit */ }
  }, [mode]);

  const light = mode === 'light';
  return (
    <button
      type="button"
      className={`theme-toggle ${light ? 'is-light' : ''} ${className}`}
      onClick={() => setMode(light ? 'dark' : 'light')}
      aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
      title={light ? 'Dark mode' : 'Light mode'}
    >
      <span className="tt-knob" aria-hidden="true">
        {light ? (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
        )}
      </span>
    </button>
  );
}
