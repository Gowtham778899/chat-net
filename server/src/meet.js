// =====================================================================
// MEET — the live meeting rooms behind the Meet tab (Zoom-style).
//
// Everything here is in memory: who is in each room, the waiting room,
// in-meeting chat, polls, whiteboard and breakout rooms. Video and audio go
// browser-to-browser (WebRTC); this file only passes the connection
// messages ("signals") between people in the same room.
//
// Client side: client/src/components/meet/ (MeetRoom.jsx is the entry).
//
// Roles:  host     the person who created the meeting
//         cohost   promoted by the host (or picked automatically when no host is in)
//         guest    everyone else
// =====================================================================
const crypto = require('crypto');
const Meet = require('./models/Meet');
const Message = require('./models/Message');
const User = require('./models/User');
const { groupRoom } = require('./chat');

const MAX_PEOPLE = 12;           // everyone connects to everyone, so keep rooms small
const CHAT_KEEP = 200;           // in-meeting chat messages remembered per room
const BOARD_KEEP = 4000;         // whiteboard strokes remembered per room
const roomName = (code) => `meet:${code}`;

let io = null;
const rooms = new Map();         // code -> room (see newRoom)

// ---------- Room helpers ----------
function newRoom(m) {
  return {
    code: m.code, meetId: String(m._id), title: m.title,
    hostId: String(m.host), cohostIds: new Set((m.cohosts || []).map(String)),
    waitingRoom: !!m.waitingRoom, passcode: m.passcode || null,
    locked: false, allowUnmute: true, allowShare: 'all', allowChat: 'all', captions: false,
    peers: new Map(),            // socket id -> peer
    waiting: new Map(),          // socket id -> person waiting to be let in
    removed: new Set(),          // user ids the host removed (can't come back)
    chat: [], polls: new Map(), boards: new Map(),
    breakouts: { open: false, rooms: [] },
    sharer: null,                // socket id of whoever is sharing their screen
    startedAt: Date.now(),
  };
}
const manager = (room, peer) => peer && (peer.role === 'host' || peer.role === 'cohost');
const groupOf = (peer) => peer?.breakout || 'main';   // main room or a breakout room id
const sameGroup = (a, b) => groupOf(a) === groupOf(b);
const peerOut = (p) => ({
  sid: p.sid, userId: p.userId, name: p.name, avatarColor: p.avatarColor, avatarUrl: p.avatarUrl,
  role: p.role, mic: p.mic, cam: p.cam, screen: p.screen, hand: p.hand, handAt: p.handAt,
  breakout: p.breakout, assign: p.assign, recording: p.recording, joinedAt: p.joinedAt,
});
const isLive = (code) => !!rooms.get(code)?.peers.size;
const count = (code) => rooms.get(code)?.peers.size || 0;

// Work out everyone's role. If no host or co-host is in the room, the person
// who has been there longest becomes co-host so someone can run it.
function refreshRoles(room) {
  for (const p of room.peers.values()) {
    p.role = p.userId === room.hostId ? 'host' : room.cohostIds.has(p.userId) || p.autoCohost ? 'cohost' : 'guest';
  }
  const someoneInCharge = [...room.peers.values()].some((p) => p.role !== 'guest');
  if (!someoneInCharge && room.peers.size) {
    const oldest = [...room.peers.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
    oldest.autoCohost = true; oldest.role = 'cohost';
  }
}

// Poll summary for one viewer: counts are hidden from guests until the host shares results
function pollsFor(room, viewer) {
  return [...room.polls.values()].map((pl) => {
    const counts = pl.options.map(() => 0);
    for (const i of pl.votes.values()) counts[i] += 1;
    const show = manager(room, viewer) || pl.shared;
    return {
      id: pl.id, question: pl.question, options: pl.options, open: pl.open, shared: pl.shared,
      total: pl.votes.size, counts: show ? counts : null, myVote: pl.votes.has(viewer.userId) ? pl.votes.get(viewer.userId) : null,
    };
  });
}

// Send everyone their view of the room
function pushState(room) {
  refreshRoles(room);
  const people = [...room.peers.values()].map(peerOut);
  const waiting = [...room.waiting.values()].map((w) => ({ sid: w.sid, userId: w.userId, name: w.name, avatarColor: w.avatarColor, avatarUrl: w.avatarUrl, at: w.at }));
  for (const p of room.peers.values()) {
    io.to(p.sid).emit('meet:state', {
      code: room.code, title: room.title, startedAt: room.startedAt, me: p.sid,
      people, waiting: manager(room, p) ? waiting : [], waitingCount: waiting.length,
      locked: room.locked, waitingRoom: room.waitingRoom, allowUnmute: room.allowUnmute, allowShare: room.allowShare, allowChat: room.allowChat, captions: room.captions,
      passcode: manager(room, p) ? room.passcode : undefined,
      sharer: room.sharer, breakouts: room.breakouts, polls: pollsFor(room, p),
    });
  }
}

// Let someone in (from the door or from the waiting room)
function admit(room, socket, person) {
  room.waiting.delete(socket.id);
  socket.join(roomName(room.code));
  const peer = {
    ...person, sid: socket.id, mic: false, cam: false, screen: false, hand: false, handAt: null,
    breakout: null, assign: null, recording: false, joinedAt: Date.now(), role: 'guest',
  };
  room.peers.set(socket.id, peer);
  socket.data.meet = room.code;
  pushState(room);
  // Catch them up on chat and the whiteboard of the main room
  io.to(socket.id).emit('meet:admitted', {
    me: socket.id,
    chat: room.chat.filter((c) => !c.to && c.group === 'main').slice(-100),
  });
  if (room.peers.size === 1) Meet.updateOne({ code: room.code, startedAt: null }, { startedAt: new Date() }).catch(() => {});
}

// Someone leaves (or is removed, or closes the tab)
function leave(room, sid, { silent } = {}) {
  const p = room.peers.get(sid);
  room.waiting.delete(sid);
  if (!p) {
    if (room.peers.size) pushState(room);
    else if (!room.waiting.size) rooms.delete(room.code); // nobody left at all
    return;
  }
  room.peers.delete(sid);
  io.sockets.sockets.get(sid)?.leave(roomName(room.code));
  if (room.sharer === sid) room.sharer = null;
  if (!silent) io.to(roomName(room.code)).emit('meet:left', { sid });
  if (!room.peers.size) {
    // Empty room: tell anyone still waiting, then forget it
    for (const w of room.waiting.keys()) io.to(w).emit('meet:ended', { reason: 'empty' });
    rooms.delete(room.code);
    // Instant meetings end when everyone has left; scheduled ones can be joined again
    Meet.findOne({ code: room.code }).then(async (m) => {
      if (m && !m.startsAt && !m.endedAt) { m.endedAt = new Date(); await m.save(); await markCards(m); }
    }).catch(() => {});
    return;
  }
  pushState(room);
}

// Invite cards in chats show "Meeting ended"
async function markCards(m) {
  if (!m.cards?.length) return;
  await Message.updateMany({ _id: { $in: m.cards } }, { 'meet.ended': true });
  const msgs = await Message.find({ _id: { $in: m.cards } }).select('from to group').lean();
  for (const c of msgs) {
    const patch = { _id: String(c._id), from: String(c.from), to: c.to && String(c.to), group: c.group && String(c.group), meet: { code: m.code, title: m.title, host: String(m.host), startsAt: m.startsAt, hasPasscode: !!m.passcode, ended: true } };
    if (c.group) io.to(groupRoom(c.group)).emit('message:patch', patch);
    else io.to(String(c.to)).to(String(c.from)).emit('message:patch', patch);
  }
}

// Host ends the meeting for everyone (or it was cancelled)
async function endRoom(code, reason = 'ended') {
  const room = rooms.get(code);
  if (room) {
    io.to(roomName(code)).emit('meet:ended', { reason });
    for (const w of room.waiting.keys()) io.to(w).emit('meet:ended', { reason });
    for (const sid of room.peers.keys()) io.sockets.sockets.get(sid)?.leave(roomName(code));
    rooms.delete(code);
  }
  const m = await Meet.findOne({ code });
  if (m) { if (!m.endedAt) { m.endedAt = new Date(); await m.save(); } await markCards(m); }
}

// The host changed settings in the Meet tab while the room is open
function settingsChanged(m) {
  const room = rooms.get(m.code);
  if (!room) return;
  Object.assign(room, { title: m.title, waitingRoom: m.waitingRoom, passcode: m.passcode || null });
  pushState(room);
}

// ---------- Socket events ----------
function init(_io) { io = _io; }

function attach(socket, userId) {
  const me = String(userId);
  const roomOf = () => rooms.get(socket.data.meet || socket.data.meetWaiting);
  const peerOf = (room) => room?.peers.get(socket.id);
  const ack = (fn) => (typeof fn === 'function' ? fn : () => {});
  const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  // ----- Join (with passcode). Answers { ok, waiting } or { error } -----
  socket.on('meet:join', async ({ code, passcode } = {}, cb) => {
    cb = ack(cb);
    try {
      code = String(code || '').toLowerCase().trim();
      const m = await Meet.findOne({ code });
      if (!m || m.cancelled) return cb({ error: 'This meeting was cancelled or doesn’t exist.' });
      if (m.endedAt && !m.startsAt) return cb({ error: 'This meeting has ended.' });
      const room = rooms.get(code) || newRoom(m);
      const isHostish = String(m.host) === me || room.cohostIds.has(me);
      if (room.removed.has(me)) return cb({ error: 'The host removed you from this meeting.' });
      // People invited through a chat card don't need the passcode (like a Zoom link with the passcode in it)
      const invited = (m.invitees || []).map(String).includes(me);
      if (room.passcode && !isHostish && !invited && String(passcode || '').trim() !== room.passcode) return cb({ error: 'Wrong passcode.', needPasscode: true });
      if (room.locked && !isHostish) return cb({ error: 'The host has locked this meeting.' });
      if (room.peers.size >= MAX_PEOPLE) return cb({ error: `This meeting is full (${MAX_PEOPLE} people).` });
      // Leave any other meeting this tab was in
      const old = roomOf(); if (old && old.code !== code) leave(old, socket.id);

      const u = await User.findById(me).select('name avatarColor avatarUrl').lean();
      const person = { userId: me, name: u?.name || 'Someone', avatarColor: u?.avatarColor, avatarUrl: u?.avatarUrl, at: Date.now() };
      rooms.set(code, room);
      if (room.waitingRoom && !isHostish) {
        room.waiting.set(socket.id, { ...person, sid: socket.id });
        socket.data.meetWaiting = code;
        pushState(room); // hosts see the new person in the waiting list
        for (const p of room.peers.values()) if (manager(room, p)) io.to(p.sid).emit('meet:knock', { name: person.name });
        return cb({ ok: true, waiting: true, title: room.title });
      }
      admit(room, socket, person);
      cb({ ok: true, title: room.title });
    } catch (err) {
      console.error('meet:join', err.message);
      cb({ error: 'Could not join. Please try again.' });
    }
  });

  socket.on('meet:leave', () => { const r = roomOf(); if (r) leave(r, socket.id); socket.data.meet = null; socket.data.meetWaiting = null; });
  socket.on('disconnect', () => { const r = roomOf(); if (r) leave(r, socket.id); });

  // ----- My mic / camera / hand / recording -----
  socket.on('meet:media', ({ mic, cam } = {}) => {
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    if (mic && !p.mic && !room.allowUnmute && !manager(room, p)) { io.to(socket.id).emit('meet:force', { action: 'mute', note: 'The host has turned off unmuting.' }); mic = false; }
    p.mic = !!mic; p.cam = !!cam; pushState(room);
  });
  socket.on('meet:hand', ({ up } = {}) => {
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    p.hand = !!up; p.handAt = up ? Date.now() : null; pushState(room);
  });
  socket.on('meet:recording', ({ on } = {}) => {
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    p.recording = !!on && manager(room, p); pushState(room);
    if (p.recording) io.to(roomName(room.code)).emit('meet:notice', { text: `${p.name} started recording on their computer.` });
  });

  // ----- Screen share: one person at a time -----
  socket.on('meet:screen', ({ on } = {}, cb) => {
    cb = ack(cb);
    const room = roomOf(); const p = peerOf(room); if (!p) return cb({ error: 'Not in a meeting.' });
    if (on) {
      if (room.allowShare === 'host' && !manager(room, p)) return cb({ error: 'Only the host can share their screen right now.' });
      if (room.sharer && room.sharer !== socket.id && room.peers.get(room.sharer)?.screen) return cb({ error: `${room.peers.get(room.sharer).name} is already sharing.` });
      room.sharer = socket.id; p.screen = true;
    } else { p.screen = false; if (room.sharer === socket.id) room.sharer = null; }
    pushState(room); cb({ ok: true });
  });

  // ----- WebRTC signals: only between two people in the same (breakout) room -----
  socket.on('meet:signal', ({ to, data } = {}) => {
    const room = roomOf(); const p = peerOf(room); const q = room?.peers.get(to);
    if (p && q && sameGroup(p, q)) io.to(to).emit('meet:signal', { from: socket.id, data });
  });

  // ----- Reactions and live captions (same room only) -----
  const toGroup = (room, p, event, payload) => { for (const q of room.peers.values()) if (sameGroup(p, q)) io.to(q.sid).emit(event, payload); };
  const REACTIONS = ['👍', '👏', '❤️', '😂', '😮', '🎉'];
  socket.on('meet:react', ({ emoji } = {}) => {
    const room = roomOf(); const p = peerOf(room); if (!p || !REACTIONS.includes(emoji)) return;
    toGroup(room, p, 'meet:react', { sid: p.sid, name: p.name, emoji });
  });
  socket.on('meet:caption', ({ text, final } = {}) => {
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    toGroup(room, p, 'meet:caption', { sid: p.sid, name: p.name, text: clean(text, 300), final: !!final });
  });
  socket.on('meet:help', () => { // "Ask for help" from a breakout room
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    const rn = room.breakouts.rooms.find((r) => r.id === p.breakout)?.name || 'a breakout room';
    for (const q of room.peers.values()) if (manager(room, q)) io.to(q.sid).emit('meet:notice', { text: `🙋 ${p.name} asked for help in ${rn}.`, help: p.breakout });
  });

  // ----- In-meeting chat: everyone, or privately to one person -----
  socket.on('meet:chat', ({ text, to } = {}) => {
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    text = String(text ?? '').trim().slice(0, 1000);
    if (!text) return;
    if (!manager(room, p) && (room.allowChat === 'off' || (room.allowChat === 'host' && !(to && manager(room, room.peers.get(to)))))) {
      return io.to(socket.id).emit('meet:notice', { text: room.allowChat === 'off' ? 'The host turned off chat.' : 'You can only message the host right now.' });
    }
    const target = to ? room.peers.get(to) : null;
    if (to && !target) return;
    const msg = { id: crypto.randomUUID(), from: { sid: p.sid, name: p.name }, text, at: Date.now(), to: target ? target.sid : null, toName: target?.name, group: groupOf(p) };
    room.chat.push(msg); if (room.chat.length > CHAT_KEEP) room.chat.shift();
    if (target) io.to(target.sid).to(p.sid).emit('meet:chat', msg);
    else toGroup(room, p, 'meet:chat', msg);
  });

  // ----- Polls: host creates, everyone votes, host shares results -----
  socket.on('meet:poll', ({ action, id, question, options, index } = {}, cb) => {
    cb = ack(cb);
    const room = roomOf(); const p = peerOf(room); if (!p) return cb({ error: 'Not in a meeting.' });
    if (action === 'create') {
      if (!manager(room, p)) return cb({ error: 'Only the host can create polls.' });
      const opts = (Array.isArray(options) ? options : []).map((o) => clean(o, 80)).filter(Boolean).slice(0, 6);
      question = clean(question, 200);
      if (!question || opts.length < 2) return cb({ error: 'Write a question and at least two options.' });
      const pl = { id: crypto.randomUUID(), question, options: opts, votes: new Map(), open: true, shared: false };
      room.polls.set(pl.id, pl);
      io.to(roomName(room.code)).emit('meet:notice', { text: `📊 New poll: ${question}`, poll: pl.id });
    } else {
      const pl = room.polls.get(id); if (!pl) return cb({ error: 'Poll not found.' });
      if (action === 'vote') {
        if (!pl.open) return cb({ error: 'This poll has closed.' });
        if (!(index >= 0 && index < pl.options.length)) return cb({ error: 'Pick an option.' });
        pl.votes.set(p.userId, Number(index));
      } else if (!manager(room, p)) return cb({ error: 'Only the host can do that.' });
      else if (action === 'end') pl.open = false;
      else if (action === 'share') { pl.shared = true; pl.open = false; }
      else if (action === 'delete') room.polls.delete(id);
    }
    pushState(room); cb({ ok: true });
  });

  // ----- Whiteboard: shared strokes per room (main / each breakout room) -----
  socket.on('meet:board', ({ action, stroke } = {}, cb) => {
    const room = roomOf(); const p = peerOf(room); if (!p) return;
    const key = groupOf(p);
    const board = room.boards.get(key) || [];
    if (action === 'get') return ack(cb)(board); // the board opens: send what's drawn so far
    if (action === 'stroke' && stroke && Array.isArray(stroke.points)) {
      const s = {
        id: crypto.randomUUID(), by: p.sid,
        tool: stroke.tool === 'erase' ? 'erase' : 'pen',
        color: /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : '#1c1b29',
        size: Math.min(40, Math.max(1, Number(stroke.size) || 3)),
        points: stroke.points.slice(0, 2000).map(([x, y]) => [Math.round(Math.min(1, Math.max(0, x)) * 1e4) / 1e4, Math.round(Math.min(1, Math.max(0, y)) * 1e4) / 1e4]),
      };
      board.push(s); if (board.length > BOARD_KEEP) board.shift();
      room.boards.set(key, board);
      toGroup(room, p, 'meet:board', { action: 'stroke', stroke: s });
    } else if (action === 'clear' && manager(room, p)) {
      room.boards.set(key, []);
      toGroup(room, p, 'meet:board', { action: 'clear' });
    } else if (action === 'undo') {
      const i = board.map((s) => s.by).lastIndexOf(p.sid);
      if (i >= 0) { const [s] = board.splice(i, 1); toGroup(room, p, 'meet:board', { action: 'remove', id: s.id }); }
    }
  });

  // ----- Host and co-host controls -----
  socket.on('meet:host', async ({ action, target, value } = {}, cb) => {
    cb = ack(cb);
    const room = roomOf(); const p = peerOf(room);
    if (!manager(room, p)) return cb({ error: 'Only the host or a co-host can do that.' });
    const t = target ? room.peers.get(target) : null;
    const w = target ? room.waiting.get(target) : null;
    const hostOnly = () => { if (p.role !== 'host') { cb({ error: 'Only the host can do that.' }); return true; } return false; };
    switch (action) {
      // Waiting room
      case 'admit': { const s = w && io.sockets.sockets.get(w.sid); if (s) admit(room, s, w); else if (w) room.waiting.delete(w.sid); break; }
      case 'admitAll': for (const x of [...room.waiting.values()]) { const s = io.sockets.sockets.get(x.sid); if (s) admit(room, s, x); } break;
      case 'deny': if (w) { room.waiting.delete(w.sid); io.to(w.sid).emit('meet:denied'); } break;
      // People
      case 'mute': if (t) io.to(t.sid).emit('meet:force', { action: 'mute', by: p.name }); break;
      case 'muteAll': for (const q of room.peers.values()) if (!manager(room, q)) io.to(q.sid).emit('meet:force', { action: 'mute', by: p.name }); break;
      case 'askUnmute': if (t) io.to(t.sid).emit('meet:force', { action: 'askUnmute', by: p.name }); break;
      case 'stopVideo': if (t) io.to(t.sid).emit('meet:force', { action: 'stopVideo', by: p.name }); break;
      case 'stopShare': if (t) { io.to(t.sid).emit('meet:force', { action: 'stopShare', by: p.name }); t.screen = false; if (room.sharer === t.sid) room.sharer = null; } break;
      case 'lowerHand': if (t) { t.hand = false; t.handAt = null; } break;
      case 'lowerAll': for (const q of room.peers.values()) { q.hand = false; q.handAt = null; } break;
      case 'remove':
        if (!t || t.role === 'host' || (t.role === 'cohost' && p.role !== 'host')) return cb({ error: 'You can’t remove this person.' });
        room.removed.add(t.userId);
        io.to(t.sid).emit('meet:removed');
        leave(room, t.sid);
        return cb({ ok: true });
      case 'cohost':
        if (hostOnly() || !t) return;
        if (value) room.cohostIds.add(t.userId); else { room.cohostIds.delete(t.userId); t.autoCohost = false; }
        Meet.updateOne({ code: room.code }, value ? { $addToSet: { cohosts: t.userId } } : { $pull: { cohosts: t.userId } }).catch(() => {});
        io.to(t.sid).emit('meet:notice', { text: value ? `${p.name} made you a co-host.` : 'You are no longer a co-host.' });
        break;
      // Meeting settings
      case 'lock': room.locked = !!value; break;
      case 'waitingRoom': room.waitingRoom = !!value; Meet.updateOne({ code: room.code }, { waitingRoom: !!value }).catch(() => {}); break;
      case 'allowUnmute': room.allowUnmute = !!value; break;
      case 'allowShare': room.allowShare = value === 'host' ? 'host' : 'all'; break;
      case 'captions': room.captions = !!value; io.to(roomName(room.code)).emit('meet:notice', { text: value ? `${p.name} turned on live captions.` : 'Live captions are off.' }); break;
      case 'allowChat': room.allowChat = ['all', 'host', 'off'].includes(value) ? value : 'all'; break;
      case 'end': if (hostOnly()) return; await endRoom(room.code, 'ended'); return cb({ ok: true });
      // Breakout rooms
      case 'breakoutSetup': {
        const n = Math.min(10, Math.max(1, Math.round(Number(value?.count) || 2)));
        room.breakouts = { open: false, rooms: Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, name: `Room ${i + 1}` })) };
        const guests = [...room.peers.values()].filter((q) => !manager(room, q)).sort(() => Math.random() - 0.5);
        for (const q of room.peers.values()) q.assign = null;
        if (value?.mode !== 'manual') guests.forEach((q, i) => { q.assign = `r${(i % n) + 1}`; });
        break;
      }
      case 'breakoutAssign': value = value || null; if (t && (value === null || room.breakouts.rooms.some((r) => r.id === value))) { t.assign = value; if (room.breakouts.open) t.breakout = value; } break;
      case 'breakoutOpen':
        room.breakouts.open = true;
        for (const q of room.peers.values()) if (q.assign) q.breakout = q.assign;
        io.to(roomName(room.code)).emit('meet:notice', { text: 'Breakout rooms are open.' });
        break;
      case 'breakoutJoin': // host / co-host visits a room (null = main room)
        value = value || null;
        if (value === null || room.breakouts.rooms.some((r) => r.id === value)) p.breakout = value;
        break;
      case 'breakoutClose':
        room.breakouts.open = false;
        for (const q of room.peers.values()) q.breakout = null;
        io.to(roomName(room.code)).emit('meet:notice', { text: 'Breakout rooms are closed. Welcome back to the main room.' });
        break;
      case 'broadcast': io.to(roomName(room.code)).emit('meet:notice', { text: `📣 ${p.name}: ${clean(value, 300)}`, broadcast: true }); break;
      default: return cb({ error: 'Unknown action.' });
    }
    pushState(room); cb({ ok: true });
  });
}

// ---------- "Starts in 5 minutes" reminders (called by scheduler.js every minute) ----------
async function remindDue(_io) {
  const soon = new Date(Date.now() + 5 * 60e3);
  for (let i = 0; i < 50; i++) {
    const m = await Meet.findOneAndUpdate(
      { startsAt: { $lte: soon, $gte: new Date(Date.now() - 10 * 60e3) }, reminderSent: false, cancelled: { $ne: true }, endedAt: null },
      { reminderSent: true }, { new: true },
    );
    if (!m) break;
    const inMin = Math.max(0, Math.round((m.startsAt - Date.now()) / 60e3));
    for (const u of [m.host, ...(m.cohosts || []), ...(m.invitees || [])]) (_io || io).to(String(u)).emit('meet:reminder', { code: m.code, title: m.title, inMin });
  }
}

module.exports = { init, attach, remindDue, isLive, count, endRoom, settingsChanged, MAX_PEOPLE };
