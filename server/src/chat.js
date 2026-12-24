// Helpers shared by the socket and the REST routes for 1-to-1 and group chats
const mongoose = require('mongoose');
const Group = require('./models/Group');
const User = require('./models/User');
const Message = require('./models/Message');
const { blockedBetween } = require('./blocking');

// Mongoose always creates empty nested objects, so a number in `seconds` is what marks a view-once photo
const isViewOnce = (m) => typeof m?.viewOnce?.seconds === 'number';
const sid = (v) => (v == null ? v : String(v._id || v));
const groupRoom = (id) => `g:${sid(id)}`;

// Where a message should be sent: sockets of both people, or the group room
function roomsOf(m) {
  return m.group ? [groupRoom(m.group)] : [sid(m.to), sid(m.from)];
}
function emitTo(io, m, event, data) {
  let t = io;
  for (const r of roomsOf(m)) t = t.to(r);
  t.emit(event, data);
}

// Check I can send to this person / group. Returns { to } or { group } or { error }
async function resolveTarget(me, { to, group }) {
  if (group) {
    if (!mongoose.isValidObjectId(group)) return { error: 'Unknown group' };
    const g = await Group.findById(group).lean();
    if (!g || !g.members.map(String).includes(String(me))) return { error: "You're not in this group anymore." };
    if (g.onlyAdminsSend && !g.admins.map(String).includes(String(me))) return { error: 'Only admins can send messages to this group.' };
    return { group: String(g._id), groupDoc: g };
  }
  if (!to || !mongoose.isValidObjectId(to) || String(to) === String(me)) return { error: 'Unknown user' };
  if (!(await User.exists({ _id: to }))) return { error: 'Unknown user' };
  const blockErr = await blockedBetween(me, to);
  if (blockErr) return { error: blockErr, blocked: true };
  return { to: String(to) };
}

// Can I see / act on this message?
async function canSee(me, m) {
  if (!m) return false;
  me = String(me);
  if (m.group) return !!(await Group.exists({ _id: m.group, members: me }));
  return sid(m.from) === me || sid(m.to) === me;
}

// The version of a message a particular user should get
function forUser(doc, me) {
  if (!doc) return doc;
  const m = doc.toObject ? doc.toObject() : { ...doc };
  me = String(me);
  m.starred = (m.starredBy || []).map(String).includes(me);
  delete m.starredBy;
  delete m.hiddenFor;
  // Reader turned off blue ticks → sender only ever sees "delivered"
  if (m.readHidden && sid(m.from) === me && m.status === 'read') m.status = 'delivered';
  delete m.readHidden;
  // View-once photo: never reveal the private key; send who has opened it
  if (isViewOnce(m)) {
    m.viewOnce = { seconds: m.viewOnce.seconds || 0, openedBy: (m.viewOnce.openedBy || []).map(String), expired: !!m.viewOnce.expired };
  } else delete m.viewOnce;
  for (const k of ['poll', 'todo', 'expense', 'location', 'file', 'meet']) if (m.type !== k) delete m[k];
  if (!m.buttons?.length) delete m.buttons;
  if (m.type !== 'audio') delete m.transcript;
  if (m.deleted) {
    m.text = ''; m.imageUrl = undefined; m.audioUrl = undefined; m.sticker = undefined; m.reactions = []; m.replyTo = undefined;
    m.viewOnce = undefined; m.poll = undefined; m.todo = undefined; m.expense = undefined; m.location = undefined;
    m.file = undefined; m.meet = undefined; m.transcript = undefined;
  }
  return m;
}

// Fields that can change after sending (pushed live as "message:patch")
function patchOf(m) {
  const o = m.toObject ? m.toObject() : m;
  const p = { _id: sid(o._id), to: sid(o.to), from: sid(o.from), group: sid(o.group), reactions: o.reactions || [], editedAt: o.editedAt, deleted: !!o.deleted };
  if (!o.deleted) { p.text = o.text; if (o.group) p.mentions = (o.mentions || []).map(String); }
  else { p.text = ''; p.type = ['image', 'audio', 'gif', 'sticker', 'poll', 'todo', 'expense', 'location', 'file', 'meet'].includes(o.type) ? 'text' : o.type;
    p.file = undefined; p.meet = undefined; p.transcript = undefined;
    p.viewOnce = undefined; p.poll = undefined; p.todo = undefined; p.expense = undefined; p.location = undefined; p.reactions = []; }
  return p;
}

// What a reply shows of the original message
function replySnapshot(orig) {
  if (!orig || orig.deleted) return undefined;
  const labels = { image: '📷 Photo', gif: '🎞️ GIF', sticker: '✨ Sticker', audio: '🎤 Voice message', poll: '📊 Poll', todo: '✅ List', expense: '💸 Expense', location: '📍 Live location', file: '📄 Document', meet: '📹 Meeting' };
  if (isViewOnce(orig)) return { _id: orig._id, from: orig.from, type: orig.type, text: '🕶️ View-once photo' };
  return { _id: orig._id, from: orig.from, type: orig.type, text: (orig.text || labels[orig.type] || '').slice(0, 200) };
}

// Can I read this chat (a person or a group)? Returns { to } | { group } | { error }
async function chatAccess(me, { to, group }) {
  if (group) {
    if (!mongoose.isValidObjectId(group)) return { error: 'Unknown group' };
    return (await Group.exists({ _id: group, members: me })) ? { group: String(group) } : { error: "You're not in this group." };
  }
  if (!to || !mongoose.isValidObjectId(to) || !(await User.exists({ _id: to }))) return { error: 'Unknown user' };
  return { to: String(to) };
}

// The latest text-like messages of a chat as plain lines for the AI ("Name: text"), oldest first
async function chatLines(me, t, limit = 40) {
  const filter = t.group ? { group: t.group } : { $or: [{ from: me, to: t.to }, { from: t.to, to: me }] };
  const msgs = await Message.find({ ...filter, hiddenFor: { $ne: me }, deleted: { $ne: true }, removedByAdmin: { $ne: true }, type: { $nin: ['call', 'system', 'sticker'] } })
    .sort({ createdAt: -1 }).limit(limit).lean();
  msgs.reverse();
  const ids = [...new Set(msgs.map((m) => String(m.from)))];
  const names = new Map((await User.find({ _id: { $in: ids } }).select('name').lean()).map((u) => [String(u._id), u.name.split(' ')[0]]));
  const lines = msgs.map((m) => {
    const who = String(m.from) === String(me) ? 'Me' : names.get(String(m.from)) || 'Someone';
    const body = isViewOnce(m) ? '[view-once photo]' : m.type === 'image' ? `[photo]${m.text ? ' ' + m.text : ''}` : m.type === 'audio' ? '[voice message]' : m.type === 'gif' ? '[GIF]'
      : m.type === 'poll' || m.type === 'todo' || m.type === 'expense' ? `[${m.type}] ${m.text}` : m.type === 'location' ? '[live location]' : m.type === 'file' ? `[document] ${m.file?.name || ''}` : m.type === 'meet' ? `[meeting] ${m.meet?.title || ''}` : m.text;
    return `${who}: ${String(body).replace(/\s+/g, ' ').slice(0, 300)}`;
  });
  return { lines, msgs };
}

const sameChat = (a, b) => (a.group || b.group ? sid(a.group) === sid(b.group) : [sid(a.from), sid(a.to)].sort().join() === [sid(b.from), sid(b.to)].sort().join());

module.exports = { chatAccess, chatLines, isViewOnce, sid, groupRoom, roomsOf, emitTo, resolveTarget, canSee, forUser, patchOf, replySnapshot, sameChat };
