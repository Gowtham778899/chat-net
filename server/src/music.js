// Listen together: a shared YouTube player for a chat or group.
// Anyone in the chat can add songs (a queue), play, pause, seek and skip; everyone who
// taps "Join" hears the same thing at the same time. State lives in memory (one server):
// it's lost on a restart, like a party that ends when the lights go out.
//
// The app plays songs with YouTube's own embedded player (client: ListenTogether.jsx).
// Search needs YOUTUBE_API_KEY (free, optional); without it people paste YouTube links.
const Group = require('./models/Group');
const User = require('./models/User');
const Message = require('./models/Message');
const { blockedBetween } = require('./blocking');
const { forUser, groupRoom } = require('./chat');

const sessions = new Map(); // key -> session
const MAX_QUEUE = 50;
const sid = (x) => String(x?._id || x || '');

// ---------- YouTube links ----------
function videoIdOf(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || (u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/) || [])[2];
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

// Title + channel from YouTube (also tells us if the video can be played inside other sites)
async function videoInfo(id) {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(5000) });
    if (r.status === 401 || r.status === 403) return { error: 'This video can’t be played inside other apps (the owner turned that off). Try another one.' };
    if (r.status === 404 || r.status === 400) return { error: 'That video doesn’t exist or is private.' };
    if (!r.ok) return { title: 'YouTube video', channel: '' };
    const d = await r.json();
    return { title: String(d.title || 'YouTube video').slice(0, 150), channel: String(d.author_name || '').slice(0, 80) };
  } catch { return { title: 'YouTube video', channel: '' }; } // can't reach YouTube: still try to play
}

// ---------- Which chat? (group id, or the other person's id) ----------
async function chatFor(me, chat) {
  if (!/^[a-f0-9]{24}$/.test(String(chat || '')) || String(chat) === me) return null;
  const g = await Group.findById(chat).select('members name').lean();
  if (g) return g.members.map(String).includes(me) ? { key: `g:${chat}`, group: String(chat), name: g.name } : null;
  if (!(await User.exists({ _id: chat }))) return null;
  if (await blockedBetween(me, chat)) return null;
  return { key: `dm:${[me, String(chat)].sort().join(':')}`, users: [me, String(chat)] };
}

// ---------- State ----------
const now = () => Date.now();
const positionOf = (s) => (s.playing ? s.position + (now() - s.updatedAt) / 1000 : s.position);
function advance(s) {
  const next = s.queue.shift();
  if (!next) { s.videoId = null; return; }
  Object.assign(s, next, { playing: true, position: 0, updatedAt: now(), duration: 0, startedAt: now() });
}
// A song that finished while nobody was listening moves on by itself
function tick(s) {
  let guard = 0;
  while (s.videoId && s.playing && s.duration && positionOf(s) >= s.duration + 1 && guard++ < 60) {
    const over = positionOf(s) - s.duration;
    advance(s);
    if (s.videoId) s.position = Math.max(0, over - 1);
  }
}
function view(s) {
  if (!s) return null;
  tick(s);
  if (!s.videoId) return null;
  const names = [...new Set([...s.listeners.values()].map((l) => l.name))];
  return {
    videoId: s.videoId, title: s.title, channel: s.channel, by: s.by,
    playing: s.playing, position: Math.max(0, positionOf(s)), serverNow: now(),
    queue: s.queue.map((q) => ({ videoId: q.videoId, title: q.title, channel: q.channel, by: q.by })),
    listeners: names, lastAction: s.lastAction || '',
  };
}

function broadcast(io, c) {
  const s = sessions.get(c.key);
  const state = view(s);
  if (!state && s && !s.listeners.size) sessions.delete(c.key);
  if (c.group) io.to(groupRoom(c.group)).emit('music:state', { chat: c.group, state });
  else {
    const [a, b] = c.users;
    io.to(a).emit('music:state', { chat: b, state });
    io.to(b).emit('music:state', { chat: a, state });
  }
}

// A note in the chat when a listening session starts, so others can join
async function announce(io, c, me, title) {
  const u = await User.findById(me).select('name').lean();
  const text = `🎵 ${(u?.name || 'Someone').split(' ')[0]} started Listen together: “${title}”. Open the chat to join.`;
  const other = c.group ? null : c.users.find((x) => x !== me);
  const msg = await Message.create(c.group ? { from: me, group: c.group, type: 'system', text, status: 'delivered' } : { from: me, to: other, type: 'system', text, status: 'read' });
  if (c.group) io.to(groupRoom(c.group)).emit('message:new', forUser(msg, null));
  else { io.to(other).emit('message:new', forUser(msg, other)); io.to(me).emit('message:new', forUser(msg, me)); }
}

// Small per-person limit so nobody can flood the chat with skips
const hits = new Map();
function allowed(me) {
  const t = now(); const h = (hits.get(me) || []).filter((x) => t - x < 60000);
  if (h.length >= 40) return false;
  h.push(t); hits.set(me, h); return true;
}

function attach(io, socket, me) {
  const who = async () => (await User.findById(me).select('name').lean())?.name || 'Someone';
  const handle = (fn) => async (data = {}, ack = () => {}) => {
    try {
      if (typeof ack !== 'function') ack = () => {};
      const c = await chatFor(me, data.chat);
      if (!c) return ack({ error: 'Chat not found' });
      await fn(c, data, ack);
    } catch (err) { console.error('music:', err.message); ack({ error: 'Something went wrong' }); }
  };

  socket.on('music:get', handle(async (c, d, ack) => ack({ state: view(sessions.get(c.key)) })));

  socket.on('music:add', handle(async (c, d, ack) => {
    if (!allowed(me)) return ack({ error: 'Slow down a little 🙂' });
    const id = videoIdOf(d.url);
    if (!id) return ack({ error: 'Paste a YouTube link (youtube.com or youtu.be).' });
    const info = await videoInfo(id);
    if (info.error) return ack({ error: info.error });
    const name = await who();
    const item = { videoId: id, title: info.title, channel: info.channel, by: { _id: me, name } };
    let s = sessions.get(c.key);
    const fresh = !s || !view(s);
    if (fresh) {
      s = { queue: [], listeners: s?.listeners || new Map() };
      sessions.set(c.key, s);
      Object.assign(s, item, { playing: true, position: 0, updatedAt: now(), duration: 0, startedAt: now(), lastAction: `${name.split(' ')[0]} started it` });
    } else {
      if (s.queue.length >= MAX_QUEUE) return ack({ error: `The queue is full (${MAX_QUEUE} songs).` });
      s.queue.push(item);
      s.lastAction = `${name.split(' ')[0]} added “${info.title}”`;
    }
    broadcast(io, c);
    ack({ ok: true, queued: !fresh });
    if (fresh) announce(io, c, me, info.title).catch(() => {});
  }));

  socket.on('music:control', handle(async (c, d, ack) => {
    const s = sessions.get(c.key);
    if (!s || !view(s)) return ack({ error: 'Nothing is playing' });
    if (!allowed(me)) return ack({ error: 'Slow down a little 🙂' });
    const first = (await who()).split(' ')[0];
    const pos = Math.max(0, Math.min(Number(d.position) || 0, 24 * 3600));
    switch (d.action) {
      case 'pause': if (s.playing) { s.position = positionOf(s); s.playing = false; s.updatedAt = now(); s.lastAction = `Paused by ${first}`; } break;
      case 'resume': if (!s.playing) { if (d.position != null) s.position = pos; s.playing = true; s.updatedAt = now(); s.lastAction = `Resumed by ${first}`; } break;
      case 'seek': s.position = pos; s.updatedAt = now(); s.lastAction = `${first} jumped to ${Math.floor(pos / 60)}:${String(Math.floor(pos % 60)).padStart(2, '0')}`; break;
      case 'next': advance(s); s.lastAction = `Skipped by ${first}`; break;
      case 'remove': { const i = Number(d.index); if (Number.isInteger(i) && i >= 0 && i < s.queue.length) s.queue.splice(i, 1); break; }
      case 'stop': s.videoId = null; s.queue = []; break;
      default: return ack({ error: 'Unknown action' });
    }
    broadcast(io, c);
    ack({ ok: true });
  }));

  // A listener's player finished the song, or tells us how long it is
  socket.on('music:ended', handle(async (c, d, ack) => {
    const s = sessions.get(c.key);
    if (s && s.videoId === d.videoId && now() - s.startedAt > 5000) { advance(s); broadcast(io, c); }
    ack({ ok: true });
  }));
  socket.on('music:duration', handle(async (c, d) => {
    const s = sessions.get(c.key);
    const dur = Number(d.duration);
    if (s && s.videoId === d.videoId && dur > 0 && dur < 24 * 3600) s.duration = dur;
  }));

  // Join / leave listening (shows "3 listening")
  socket.on('music:listen', handle(async (c, d, ack) => {
    let s = sessions.get(c.key);
    if (!s) { s = { queue: [], listeners: new Map(), videoId: null }; sessions.set(c.key, s); }
    if (d.on) s.listeners.set(socket.id, { userId: me, name: (await who()).split(' ')[0] });
    else s.listeners.delete(socket.id);
    socket.data.music = socket.data.music || new Map();
    if (d.on) socket.data.music.set(c.key, c); else socket.data.music.delete(c.key);
    if (view(s)) broadcast(io, c);
    ack({ ok: true });
  }));

  socket.on('disconnect', () => {
    for (const [key, c] of socket.data.music || []) {
      const s = sessions.get(key);
      if (!s) continue;
      s.listeners.delete(socket.id);
      if (view(s)) broadcast(io, c);
    }
  });
}

// Forget sessions nobody has touched for 6 hours
setInterval(() => {
  for (const [k, s] of sessions) if (!s.listeners.size && now() - (s.updatedAt || 0) > 6 * 3600e3) sessions.delete(k);
}, 30 * 60e3).unref();

// ---------- Search (optional) ----------
async function search(q) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return { needKey: true, results: [] };
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=8&safeSearch=moderate&q=${encodeURIComponent(q)}&key=${key}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`YouTube search failed (${r.status})`);
  const d = await r.json();
  const un = (t) => String(t || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return {
    results: (d.items || []).filter((i) => i.id?.videoId).map((i) => ({
      videoId: i.id.videoId, title: un(i.snippet?.title), channel: un(i.snippet?.channelTitle),
      thumb: i.snippet?.thumbnails?.default?.url,
    })),
  };
}

module.exports = { attach, search, videoIdOf, _sessions: sessions };
