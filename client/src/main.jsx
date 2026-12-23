// Entry point of the user app (index.html). The admin panel has its own entry: src/admin/main.jsx.
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/index.css';
import { applyMode, readMode } from './components/ThemeToggle.jsx';

// Apply the saved light/dark choice before the first paint, so the page never flashes the wrong colours
applyMode(readMode());

createRoot(document.getElementById('root')).render(<App />);

// Installable app: register the service worker (public/sw.js) on the live site only
// Admin-panel previews of a code review (VITE_PREVIEW = review number): show a banner, no service worker
if (import.meta.env.VITE_PREVIEW) {
  const bar = document.createElement('div');
  bar.textContent = `Preview of code review #${import.meta.env.VITE_PREVIEW} — real data, so use a test account`;
  bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:6px 10px;text-align:center;font:600 12px system-ui;background:#f59e0b;color:#1c1b29';
  document.body.appendChild(bar);
} else if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
// Chrome / Edge / Android offer "Install app": keep the offer so Profile → Install the app can show it
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e; window.dispatchEvent(new Event('chatnet:installable')); });
