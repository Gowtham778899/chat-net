// Meet tab: create, list, view, edit and cancel meetings.
// The live room (joining, video, chat, polls…) runs over the socket: see meet.js.
//
//   POST   /api/meet            new meeting (instant or scheduled), optional invite card in a chat
//   GET    /api/meet            my upcoming and recent meetings
//   GET    /api/meet/:code      details before joining
//   PATCH  /api/meet/:code      host edits title / time / passcode / waiting room
//   DELETE /api/meet/:code      host cancels
const express = require('express');
const crypto = require('crypto');
const Meet = require('../models/Meet');
const Message = require('../models/Message');
const User = require('../models/User');
const { resolveTarget, forUser, groupRoom } = require('../chat');
const live = require('../meet');

const router = express.Router();
const safe = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((err) => {
  console.error('meet:', err.message);
  if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
});
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// "abc-defg-hij": easy to read out, hard to guess (26^10 combinations)
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const makeCode = () => {
  const b = crypto.randomBytes(10);
  const s = Array.from(b, (x) => LETTERS[x % 26]).join('');
  return `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}`;
};
const makePasscode = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');

const isHost = (m, userId) => String(m.host) === String(userId) || (m.cohosts || []).map(String).includes(String(userId));

// What the app gets about a meeting. The passcode only goes to the host and co-hosts.
async function meetOut(m, userId) {
  const host = await User.findById(m.host).select('name username avatarColor avatarUrl').lean();
  const mine = isHost(m, userId);
  return {
    _id: String(m._id), code: m.code, title: m.title,
    host: host ? { _id: String(host._id), name: host.name, username: host.username, avatarColor: host.avatarColor, avatarUrl: host.avatarUrl } : null,
    isHost: String(m.host) === String(userId), isCohost: mine && String(m.host) !== String(userId),
    startsAt: m.startsAt || null, durationMin: m.durationMin, waitingRoom: m.waitingRoom,
    // Invited people skip the passcode, so their app doesn't ask for it
    hasPasscode: !!m.passcode && !mine && !(m.invitees || []).map(String).includes(String(userId)), passcode: mine ? m.passcode || null : undefined,
    live: live.isLive(m.code), people: live.count(m.code),
    ended: !!m.endedAt, cancelled: !!m.cancelled, createdAt: m.createdAt,
  };
}

// Post the invite card into a chat (1-to-1 or group)
async function postCard(req, m, target) {
  const message = await Message.create({
    from: req.userId, ...(target.group ? { group: target.group } : { to: target.to }), type: 'meet',
    text: m.title,
    meet: { code: m.code, title: m.title, host: m.host, startsAt: m.startsAt, hasPasscode: !!m.passcode, ended: false },
    status: 'delivered',
  });
  const io = req.app.get('io');
  const out = forUser(message, req.userId);
  if (target.group) io.to(groupRoom(target.group)).emit('message:new', out);
  else io.to(target.to).to(String(req.userId)).emit('message:new', out);
  return message;
}

// ---------- New meeting ----------
router.post('/', safe(async (req, res) => {
  const title = clean(req.body.title, 100) || 'Meeting';
  let startsAt = null;
  if (req.body.startsAt) {
    startsAt = new Date(req.body.startsAt);
    if (Number.isNaN(startsAt.getTime())) return res.status(400).json({ error: 'Pick a valid date and time.' });
    if (startsAt < new Date(Date.now() - 5 * 60e3)) return res.status(400).json({ error: 'Pick a time in the future.' });
    if (startsAt > new Date(Date.now() + 366 * 864e5)) return res.status(400).json({ error: 'Pick a time within the next year.' });
  }
  const durationMin = Math.min(600, Math.max(15, Math.round(Number(req.body.durationMin) || 60)));
  // Invite card target (optional)
  let target = null;
  if (req.body.to || req.body.group) {
    target = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
    if (target.error) return res.status(target.blocked ? 403 : 400).json({ error: target.error });
  }
  const invitees = target?.group ? target.groupDoc.members.filter((u) => String(u) !== String(req.userId)) : target?.to ? [target.to] : [];

  let m = null;
  for (let i = 0; i < 5 && !m; i++) {
    try {
      m = await Meet.create({
        code: makeCode(), title, host: req.userId, startsAt, durationMin, invitees,
        passcode: req.body.passcode === false ? undefined : makePasscode(), // on by default, like Zoom
        waitingRoom: req.body.waitingRoom !== false,
      });
    } catch (err) { if (err.code !== 11000) throw err; } // same code by chance: try again
  }
  let message = null;
  if (target) {
    message = await postCard(req, m, target);
    m.cards.push(message._id); await m.save();
  }
  res.status(201).json({ meeting: await meetOut(m, req.userId), message: message ? forUser(message, req.userId) : undefined });
}));

// ---------- My meetings ----------
router.get('/', safe(async (req, res) => {
  const me = req.userId;
  const mine = { $or: [{ host: me }, { cohosts: me }, { invitees: me }], cancelled: { $ne: true } };
  const [upcoming, recent] = await Promise.all([
    Meet.find({ ...mine, endedAt: null, $and: [{ $or: [{ startsAt: null }, { startsAt: { $gte: new Date(Date.now() - 864e5) } }] }] }).sort({ startsAt: 1, createdAt: -1 }).limit(30),
    Meet.find({ ...mine, endedAt: { $ne: null } }).sort({ endedAt: -1 }).limit(15),
  ]);
  // Instant meetings nobody joined for 12 hours drop off the list
  const fresh = upcoming.filter((m) => m.startsAt || live.isLive(m.code) || Date.now() - m.createdAt < 12 * 3600e3);
  res.json({
    upcoming: await Promise.all(fresh.map((m) => meetOut(m, me))),
    recent: await Promise.all(recent.map((m) => meetOut(m, me))),
  });
}));

const findByCode = (code) => Meet.findOne({ code: String(code || '').toLowerCase().trim() });

// ---------- Details before joining ----------
router.get('/:code', safe(async (req, res) => {
  const m = await findByCode(req.params.code);
  if (!m || m.cancelled) return res.status(404).json({ error: 'No meeting with this code. Check it and try again.' });
  res.json({ meeting: await meetOut(m, req.userId) });
}));

// ---------- Invite card into another chat (host or co-host) ----------
router.post('/:code/invite', safe(async (req, res) => {
  const m = await findByCode(req.params.code);
  if (!m || m.cancelled || m.endedAt) return res.status(404).json({ error: 'Meeting not found.' });
  if (!isHost(m, req.userId)) return res.status(403).json({ error: 'Only the host or a co-host can send invites.' });
  const target = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
  if (target.error) return res.status(target.blocked ? 403 : 400).json({ error: target.error });
  const message = await postCard(req, m, target);
  const add = target.group ? target.groupDoc.members.filter((u) => String(u) !== String(req.userId)) : [target.to];
  await Meet.updateOne({ _id: m._id }, { $push: { cards: message._id }, $addToSet: { invitees: { $each: add } } });
  res.status(201).json({ message: forUser(message, req.userId) });
}));

// ---------- Host edits ----------
router.patch('/:code', safe(async (req, res) => {
  const m = await findByCode(req.params.code);
  if (!m || m.cancelled) return res.status(404).json({ error: 'Meeting not found.' });
  if (String(m.host) !== String(req.userId)) return res.status(403).json({ error: 'Only the host can change this meeting.' });
  if (req.body.title !== undefined) m.title = clean(req.body.title, 100) || m.title;
  if (req.body.startsAt !== undefined) {
    const d = req.body.startsAt ? new Date(req.body.startsAt) : null;
    if (d && Number.isNaN(d.getTime())) return res.status(400).json({ error: 'Pick a valid date and time.' });
    m.startsAt = d; m.reminderSent = false;
  }
  if (req.body.waitingRoom !== undefined) m.waitingRoom = !!req.body.waitingRoom;
  if (req.body.passcode !== undefined) m.passcode = req.body.passcode ? makePasscode() : undefined; // true = new passcode
  await m.save();
  await Message.updateMany({ _id: { $in: m.cards } }, { 'meet.title': m.title, 'meet.startsAt': m.startsAt, 'meet.hasPasscode': !!m.passcode, text: m.title });
  live.settingsChanged(m);
  res.json({ meeting: await meetOut(m, req.userId) });
}));

// ---------- Cancel ----------
router.delete('/:code', safe(async (req, res) => {
  const m = await findByCode(req.params.code);
  if (!m || m.cancelled) return res.status(404).json({ error: 'Meeting not found.' });
  if (String(m.host) !== String(req.userId)) return res.status(403).json({ error: 'Only the host can cancel this meeting.' });
  m.cancelled = true; m.endedAt = m.endedAt || new Date();
  await m.save();
  await live.endRoom(m.code, 'cancelled');
  res.json({ ok: true });
}));

module.exports = router;
