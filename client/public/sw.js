// Chat Net service worker: makes the site installable as an app and lets it
// open quickly (and show a friendly page) when the network is slow or gone.
//
// Rules:
//   - /api, /socket.io, /uploads and /admin are NEVER cached (always live data).
//   - Pages: try the network first; if offline, use the last saved copy.
//   - Built files in /assets/ (their names change on every release): cache first.
// Bump VERSION to throw away old caches.
const VERSION = 'chatnet-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/logo.png', '/favicon-64.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (/^\/(api|socket\.io|uploads|admin)/.test(url.pathname)) return; // live data: browser handles it

  // Page loads (also /meet/abc-defg-hij links): network first, saved copy when offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('/', copy)); return res; })
        .catch(() => caches.match('/').then((r) => r || new Response('<h1>You’re offline</h1><p>Chat Net will reconnect when you’re back online.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))),
    );
    return;
  }

  // Built JS / CSS / fonts / icons: cache first, then keep a copy
  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname) || /\.(png|svg|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  }
});
