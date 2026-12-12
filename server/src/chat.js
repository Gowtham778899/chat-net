// Helpers shared by the socket and the REST routes for 1-to-1 and group chats
const mongoose = require('mongoose');
const Group = require('./models/Group');
const User = require('./models/User');
const { blockedBetween } = require('./blocking');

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
  if (m.deleted) {
    m.text = ''; m.imageUrl = undefined; m.audioUrl = undefined; m.sticker = undefined; m.reactions = []; m.replyTo = undefined;
  }
  return m;
}

// Fields that can change after sending (pushed live as "message:patch")
function patchOf(m) {
  const o = m.toObject ? m.toObject() : m;
  const p = { _id: sid(o._id), to: sid(o.to), from: sid(o.from), group: sid(o.group), reactions: o.reactions || [], editedAt: o.editedAt, deleted: !!o.deleted };
  if (!o.deleted) p.text = o.text;
  else { p.text = ''; p.type = o.type === 'image' || o.type === 'audio' || o.type === 'gif' || o.type === 'sticker' ? 'text' : o.type; p.reactions = []; }
  return p;
}

// What a reply shows of the original message
function replySnapshot(orig) {
  if (!orig || orig.deleted) return undefined;
  const labels = { image: '📷 Photo', gif: '🎞️ GIF', sticker: '✨ Sticker', audio: '🎤 Voice message' };
  return { _id: orig._id, from: orig.from, type: orig.type, text: (orig.text || labels[orig.type] || '').slice(0, 200) };
}

const sameChat = (a, b) => (a.group || b.group ? sid(a.group) === sid(b.group) : [sid(a.from), sid(a.to)].sort().join() === [sid(b.from), sid(b.to)].sort().join());

module.exports = { sid, groupRoom, roomsOf, emitTo, resolveTarget, canSee, forUser, patchOf, replySnapshot, sameChat };
