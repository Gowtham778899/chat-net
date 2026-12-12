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
