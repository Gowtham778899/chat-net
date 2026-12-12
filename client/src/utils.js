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
  if (msg.removedByAdmin) return '🚫 Message removed';
  if (msg.deleted) return msg.from === myId ? '🚫 You deleted this message' : '🚫 This message was deleted';
  if (msg.type === 'system') return msg.text;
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
