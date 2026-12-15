// Leave VITE_API_URL empty when the server also serves this app (recommended).
// Set it (e.g. https://chat-net-api.onrender.com) only if the frontend is hosted separately.
export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'chatnet_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) =>
  t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);

// Secret chats: while a locked chat is open, its short unlock token rides along with every request
let chatLockToken = null;
export const setChatLock = (t) => { chatLockToken = t || null; };
export const hasChatLock = () => !!chatLockToken;
export const chatLockHeaders = () => (chatLockToken ? { 'x-chatlock': chatLockToken } : {});
let onLocked = null;
export const setLockedHandler = (fn) => { onLocked = fn; };
// Premium: a 402 answer opens the "Upgrade to Premium" sheet
let onUpgrade = null;
export const setUpgradeHandler = (fn) => { onUpgrade = fn; };

export const fileUrl = (p) => (p && p.startsWith('/') ? API_BASE + p : p);

// Download a file that needs my login (documents) and save it with its name
export async function downloadFile(path, name) {
  const res = await fetch(`${API_BASE}/api${path}`, { headers: { Authorization: `Bearer ${getToken()}`, ...chatLockHeaders() } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Download failed');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name || 'file' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Open the Study hub / Premium page from anywhere (the sidebar listens)
export const openSidebar = (view, sub) => window.dispatchEvent(new CustomEvent('chatnet:nav', { detail: { view, sub } }));

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (chatLockToken) headers['x-chatlock'] = chatLockToken;

  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`${API_BASE}/api${path}`, { method, headers, body: payload });
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    if (res.status === 423) { chatLockToken = null; onLocked?.(); }
    if (res.status === 402 && data.upgrade) { err.upgrade = true; onUpgrade?.(data); }
    throw err;
  }
  return data;
}
