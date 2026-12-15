// Study rooms: small group video rooms (up to 6 people, browser-to-browser) with a shared Pomodoro timer.
// Rooms live in memory (they only exist while people are in them). The server runs the timer and
// credits focus minutes to everyone who was in the room.
const crypto = require('crypto');
const mongoose = require('mongoose');
const Message = require('./models/Message');
const { emitTo, sid } = require('./chat');
const { blockedBetween } = require('./blocking');

const MAX_PEOPLE = 6;
const EMPTY_GRACE_MS = 2 * 60 * 1000; // an empty room closes after 2 minutes
const rooms = new Map();
let io = null;

const init = (server) => { io = server; };
const get = (id) => rooms.get(String(id || ''));
const roomKey = (id) => `room:${id}`;

function create({ host, hostName, name, chat, focus, brk }) {
  const id = crypto.randomBytes(9).toString('hex');
  const room = { id, name, host, hostName, chat, focus, brk, members: new Map(), timer: { phase: 'idle', running: false }, createdAt: Date.now() };
  rooms.set(id, room);
  room.emptyTimer = setTimeout(() => end(room, 'empty'), EMPTY_GRACE_MS * 3); // nobody joined at all
  return room;
}

function publicRoom(r) {
  const t = r.timer;
  return {
    id: r.id, name: r.name, host: r.host, hostName: r.hostName, focus: r.focus, brk: r.brk, max: MAX_PEOPLE,
    timer: { phase: t.phase, running: t.running, endsAt: t.running ? t.endsAt : undefined, left: !t.running && t.left ? t.left : undefined, round: t.round || 0 },
    members: [...r.members.entries()].map(([s, m]) => ({ sid: s, userId: m.userId, name: m.name, cam: m.cam, mic: m.mic })),
    chat: r.chat.group ? { group: r.chat.group } : undefined,
  };
}
const broadcast = (r) => io?.to(roomKey(r.id)).emit('room:state', publicRoom(r));

// Members of the chat the room was started in may join
async function canJoin(userId, r) {
  userId = String(userId);
  if (r.chat.group) {
    const Group = mongoose.model('Group');
    return !!(await Group.exists({ _id: r.chat.group, members: userId }));
  }
  if (![r.chat.to, r.chat.from].includes(userId)) return false;
  return !(await blockedBetween(r.chat.to, r.chat.from));
}

// ---- timer ----
function schedule(r) {
  clearTimeout(r.timer.timeout);
  if (!r.timer.running) return;
  r.timer.timeout = setTimeout(() => phaseEnd(r), Math.max(0, r.timer.endsAt - Date.now()));
}
function creditFocus(r) {
  const { addMinutes } = require('./routes/study');
  const now = Date.now();
  const seen = new Set();
  for (const m of r.members.values()) {
    if (seen.has(m.userId)) continue; // two tabs = one person
    seen.add(m.userId);
    const from = Math.max(r.timer.phaseStart || now, m.joinedAt);
    const minutes = Math.min(r.focus, Math.round((now - from) / 60000));
    if (minutes >= 1) addMinutes(m.userId, minutes).catch(() => {});
  }
}
function startPhase(r, phase) {
  const min = phase === 'focus' ? r.focus : r.brk;
  Object.assign(r.timer, { phase, running: true, phaseStart: Date.now(), endsAt: Date.now() + min * 60000, left: undefined });
  if (phase === 'focus') r.timer.round = (r.timer.round || 0) + 1;
  schedule(r);
}
function phaseEnd(r) {
  if (!rooms.has(r.id)) return;
  const was = r.timer.phase;
  if (was === 'focus') creditFocus(r);
  startPhase(r, was === 'focus' ? 'break' : 'focus');
  io?.to(roomKey(r.id)).emit('room:phase', { phase: r.timer.phase, ended: was });
  broadcast(r);
}
function control(r, action) {
  const t = r.timer;
  if (action === 'start') {
    if (t.phase === 'idle') startPhase(r, 'focus');
    else if (!t.running && t.left) { Object.assign(t, { running: true, endsAt: Date.now() + t.left, phaseStart: Date.now() - ((t.phase === 'focus' ? r.focus : r.brk) * 60000 - t.left), left: undefined }); schedule(r); }
  } else if (action === 'pause' && t.running) {
    Object.assign(t, { running: false, left: Math.max(0, t.endsAt - Date.now()) });
    clearTimeout(t.timeout);
  } else if (action === 'skip' && t.phase !== 'idle') {
    startPhase(r, t.phase === 'focus' ? 'break' : 'focus');
  } else if (action === 'reset') {
    clearTimeout(t.timeout);
    r.timer = { phase: 'idle', running: false, round: 0 };
  } else return false;
  broadcast(r);
  return true;
}

// ---- end / leave ----
async function end(r, reason) {
  if (!rooms.has(r.id)) return;
  rooms.delete(r.id);
  clearTimeout(r.timer.timeout); clearTimeout(r.emptyTimer);
  if (r.timer.phase === 'focus' && r.timer.running) creditFocus(r);
  io?.to(roomKey(r.id)).emit('room:ended', { id: r.id, reason });
  io?.in(roomKey(r.id)).socketsLeave(roomKey(r.id));
  if (r.messageId) {
    try {
      const m = await Message.findById(r.messageId);
      if (m?.room) {
        m.room.active = false; m.room.endedAt = new Date();
        m.markModified('room');
        await m.save();
        emitTo(io, m, 'message:patch', { _id: sid(m._id), from: sid(m.from), to: sid(m.to), group: sid(m.group), room: { id: m.room.id, name: m.room.name, host: sid(m.room.host), active: false, endedAt: m.room.endedAt } });
      }
    } catch (err) { console.error('room end:', err.message); }
  }
}

function leave(socket, r) {
  if (!r?.members.has(socket.id)) return;
  const m = r.members.get(socket.id);
  // Leaving in the middle of a focus round still counts what you studied
  if (r.timer.phase === 'focus' && r.timer.running && ![...r.members.entries()].some(([s, x]) => s !== socket.id && x.userId === m.userId)) {
    const { addMinutes } = require('./routes/study');
    const minutes = Math.min(r.focus, Math.round((Date.now() - Math.max(r.timer.phaseStart, m.joinedAt)) / 60000));
    if (minutes >= 1) addMinutes(m.userId, minutes).catch(() => {});
  }
  r.members.delete(socket.id);
  socket.leave(roomKey(r.id));
  io?.to(roomKey(r.id)).emit('room:left', { sid: socket.id });
  // If the host left, the next person becomes host
  if (m.userId === r.host && r.members.size && ![...r.members.values()].some((x) => x.userId === r.host)) {
    const next = r.members.values().next().value;
    r.host = next.userId; r.hostName = next.name;
  }
  if (!r.members.size) r.emptyTimer = setTimeout(() => end(r, 'empty'), EMPTY_GRACE_MS);
  broadcast(r);
}

// Socket events for one connected user
function attach(socket, me) {
  const joined = new Set();
  socket.on('room:join', async ({ id } = {}, ack = () => {}) => {
    try {
      const r = get(id);
      if (!r || !(await canJoin(me, r))) return ack({ error: 'This study room has ended.' });
      if (r.members.has(socket.id)) return ack({ room: publicRoom(r), peers: [] });
      if (r.members.size >= MAX_PEOPLE) return ack({ error: `This room is full (${MAX_PEOPLE} people).` });
      const User = mongoose.model('User');
      const u = await User.findById(me).select('name').lean();
      clearTimeout(r.emptyTimer);
      const peers = [...r.members.keys()];
      r.members.set(socket.id, { userId: String(me), name: u?.name || 'Someone', cam: false, mic: false, joinedAt: Date.now() });
      socket.join(roomKey(r.id));
      joined.add(r.id);
      ack({ room: publicRoom(r), peers, me: socket.id });
      broadcast(r);
    } catch (err) { console.error('room join:', err.message); ack({ error: 'Could not join.' }); }
  });
  socket.on('room:leave', ({ id } = {}) => { const r = get(id); leave(socket, r); joined.delete(String(id)); });
  // WebRTC offers / answers / candidates between two people in the same room
  socket.on('room:signal', ({ id, to, data } = {}) => {
    const r = get(id);
    if (!r || !r.members.has(socket.id) || !r.members.has(to)) return;
    io.to(to).emit('room:signal', { id: r.id, from: socket.id, data });
  });
  socket.on('room:media', ({ id, cam, mic } = {}) => {
    const r = get(id);
    const m = r?.members.get(socket.id);
    if (!m) return;
    m.cam = !!cam; m.mic = !!mic;
    broadcast(r);
  });
  socket.on('room:timer', ({ id, action } = {}, ack = () => {}) => {
    const r = get(id);
    if (!r?.members.has(socket.id)) return ack({ error: 'Not in this room' });
    if (r.members.get(socket.id).userId !== r.host) return ack({ error: 'Only the host controls the timer.' });
    ack(control(r, action) ? { ok: true } : { error: 'Can’t do that now.' });
  });
  socket.on('room:end', ({ id } = {}, ack = () => {}) => {
    const r = get(id);
    if (!r?.members.has(socket.id) || r.members.get(socket.id).userId !== r.host) return ack({ error: 'Only the host can end the room.' });
    end(r, 'host'); ack({ ok: true });
  });
  socket.on('disconnect', () => { for (const id of joined) leave(socket, get(id)); });
}

module.exports = { init, create, get, publicRoom, canJoin, attach, end, MAX_PEOPLE, _rooms: rooms };
