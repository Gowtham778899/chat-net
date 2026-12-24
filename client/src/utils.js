// Small helpers shared across the app: time and date labels, message previews, avatar/name colours,
// image shrinking before upload, money formatting, mood/focus helpers.
export const initials = (name = '?') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

export const timeOf = (d) =>
  new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};

export function dayLabel(d) {
  const diff = Math.round((startOfDay(Date.now()) - startOfDay(d)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return new Date(d).toLocaleDateString([], { weekday: 'long' });
  return new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

// Chat list timestamp: time today, "Yesterday", weekday, or date
export function listTime(d) {
  const label = dayLabel(d);
  return label === 'Today' ? timeOf(d) : label;
}

export function lastSeenText(lastSeen) {
  if (!lastSeen) return '';
  const label = dayLabel(lastSeen);
  const t = timeOf(lastSeen);
  if (label === 'Today') return `last seen today at ${t}`;
  if (label === 'Yesterday') return `last seen yesterday at ${t}`;
  return `last seen ${label} at ${t}`;
}

export function formatDuration(sec = 0) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function callLabel(msg, myId) {
  const { kind, status, duration } = msg.call || {};
  const outgoing = msg.from === myId;
  const k = kind === 'video' ? 'Video call' : 'Voice call';
  if (status === 'completed') return { text: k, sub: formatDuration(duration), missed: false };
  if (status === 'declined')
    return { text: outgoing ? `${k} declined` : `Declined ${k.toLowerCase()}`, sub: '', missed: !outgoing };
  return { text: outgoing ? `${k} · No answer` : `Missed ${k.toLowerCase()}`, sub: '', missed: !outgoing };
}

export function previewText(msg, myId) {
  if (!msg) return '';
  if (msg.gone) return '⏱️ Message disappeared';
  if (msg.removedByAdmin) return '🚫 Message removed';
  if (msg.deleted) return msg.from === myId ? '🚫 You deleted this message' : '🚫 This message was deleted';
  if (msg.masked) return msg.text;
  if (msg.type === 'system') return msg.text;
  if (msg.viewOnce) return msg.viewOnce.seconds ? `🕶️ Photo (${msg.viewOnce.seconds} seconds)` : '🕶️ View-once photo';
  if (msg.type === 'poll') return `📊 ${msg.poll?.question || 'Poll'}`;
  if (msg.type === 'todo') return `✅ ${msg.todo?.title || 'List'}`;
  if (msg.type === 'expense') return `💸 ${msg.expense?.title || 'Expense'}`;
  if (msg.type === 'location') return msg.location?.ended ? '📍 Live location ended' : '📍 Live location';
  if (msg.auto) return `🤖 ${msg.text}`;
  if (msg.type === 'image') return `📷 ${msg.text || 'Photo'}`;
  if (msg.type === 'gif') return '🎞️ GIF';
  if (msg.type === 'sticker') return '✨ Sticker';
  if (msg.type === 'audio') return `🎤 Voice message (${formatDuration(msg.media?.duration || 0)})`;
  if (msg.type === 'call') {
    const c = callLabel(msg, myId);
    return `${msg.call?.kind === 'video' ? '🎥' : '📞'} ${c.text}`;
  }
  return msg.text;
}

export const makeId = () =>
  (globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

const PALETTE = ['#e76f51', '#2a9d8f', '#8e7dbe', '#d1495b', '#3a86ff', '#f4a261', '#6a994e', '#b5179e', '#118ab2', '#c77dff'];
const hash = (s = '') => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
export const colorFor = (id) => PALETTE[hash(id) % PALETTE.length];
// Name colours for people in a group chat (readable on dark bubbles)
const NAME_COLORS = ['#ffb4a2', '#8be9d4', '#ffd58a', '#c3b6ff', '#9fd3ff', '#ffa3c7', '#b8f28b', '#ffc48a'];
export const nameColor = (id) => NAME_COLORS[hash(id) % NAME_COLORS.length];

// "You, Bob, Carol"
export function memberNames(group, myId) {
  const ms = group?.members || [];
  const mine = ms.filter((u) => u._id === myId).map(() => 'You');
  return [...ms.filter((u) => u._id !== myId).map((u) => u.name.split(' ')[0]), ...mine].join(', ');
}

// Make big photos smaller before uploading (keeps uploads fast and the database small)
export async function shrinkImage(file, max = 1600, quality = 0.85) {
  if (!file || !/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 900 * 1024) { bmp.close?.(); return file; }
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    return blob && blob.size < file.size ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

// "₹1,250" from paise
export const rupees = (paise = 0) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// "In 25 min" / "Today 9:00 pm" / "Sat, 20 Dec, 12:00 am"
export function whenText(d) {
  const t = new Date(d);
  const day = dayLabel(t);
  const time = timeOf(t);
  if (day === 'Today') return `Today, ${time}`;
  if (day === 'Yesterday') return `Yesterday, ${time}`;
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  if (startOfDay(t) === startOfDay(tomorrow)) return `Tomorrow, ${time}`;
  return `${t.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

export function agoText(d) {
  const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 20) return 'just now';
  if (s < 90) return `${s} sec ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}

export const moodLine = (u) => (u?.mood ? [[u.mood.emoji, u.mood.text].filter(Boolean).join(' '), u.mood.song && `🎵 ${u.mood.song}`].filter(Boolean).join(' · ') : '');
export const inFocus = (u) => !!(u?.focusUntil && new Date(u.focusUntil) > new Date());

// Short "ding-ding" sound (meeting alerts, reminders)
export function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18, 0.36].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = [660, 880, 990][i]; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.32);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch { /* no sound available */ }
}
// Desktop notification when the tab is in the background
// Soft "pop" for a new message in a chat that isn't open
let popCtx = null;
export function pop() {
  try {
    popCtx = popCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (popCtx.state === 'suspended') popCtx.resume();
    const t = popCtx.currentTime;
    const o = popCtx.createOscillator(); const g = popCtx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(1320, t + 0.08);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(popCtx.destination); o.start(t); o.stop(t + 0.2);
  } catch { /* no sound */ }
}

export function notifyBrowser(title, body) {
  try { if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') new Notification(title, { body, icon: '/icon-512.png' }); } catch { /* ignore */ }
}
