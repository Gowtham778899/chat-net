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
const { emailReady, sendMail } = require('../mailer');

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

// ---------- Group call (the call button in a group) ----------
// Starts a meeting for the group with no waiting room, posts its card in the group and
// rings the members. If the group already has a call going, you join that one instead.
const groupCalls = new Map(); // groupId -> meeting code
router.post('/group-call', safe(async (req, res) => {
  const kind = req.body.kind === 'voice' ? 'voice' : 'video';
  const target = await resolveTarget(req.userId, { group: req.body.group });
  if (target.error) return res.status(400).json({ error: target.error });
  const g = target.groupDoc;
  const running = groupCalls.get(String(g._id));
  if (running && live.isLive(running)) {
    const m = await findByCode(running);
    if (m && !m.endedAt && !m.cancelled) {
      if (!m.invitees.map(String).includes(String(req.userId)) && String(m.host) !== String(req.userId)) { m.invitees.push(req.userId); await m.save(); }
      return res.json({ meeting: await meetOut(m, req.userId), joined: true });
    }
  }
  let m = null;
  for (let i = 0; i < 5 && !m; i++) {
    try {
      m = await Meet.create({
        code: makeCode(), title: `${g.name} call`.slice(0, 100), host: req.userId, durationMin: 60,
        invitees: g.members.filter((u) => String(u) !== String(req.userId)),
        passcode: makePasscode(), waitingRoom: false,
      });
    } catch (err) { if (err.code !== 11000) throw err; }
  }
  groupCalls.set(String(g._id), m.code);
  const message = await postCard(req, m, target);
  m.cards.push(message._id); await m.save();
  // Ring everyone else in the group (their app shows Join / Decline)
  const me = await User.findById(req.userId).select('name avatarUrl avatarColor').lean();
  const io = req.app.get('io');
  const ring = { code: m.code, kind, group: { _id: String(g._id), name: g.name, avatarUrl: g.avatarUrl }, from: { _id: String(req.userId), name: me?.name, avatarUrl: me?.avatarUrl, avatarColor: me?.avatarColor } };
  for (const u of g.members) if (String(u) !== String(req.userId)) io.to(String(u)).emit('call:group', ring);
  res.status(201).json({ meeting: await meetOut(m, req.userId), message: forUser(message, req.userId) });
}));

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

// ---------- Invite by email (host or co-host) ----------
// Each address gets the meeting code, passcode and link.
//  - Has a Chat Net account -> greeted by name, and added to the invitees
//    (so they get the 5-minute reminder and don't need to type the passcode).
//  - No account -> a friendly hello plus the steps to sign up and join.
// The answer only says which emails were sent, never who has an account,
// so nobody can use this to find out who uses Chat Net.
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const PER_DAY = 100;               // emails one person can send a day
const sentToday = new Map();       // "userId:YYYY-MM-DD" -> count (resets on restart)
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inviteEmail({ name, by, m, link, site }) {
  const when = m.startsAt
    ? new Date(m.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) + ' (India time)'
    : 'Now (the meeting has started)';
  const row = (label, value) => `<tr><td style="padding:6px 0;color:#6a6880;font-size:13px;width:130px;">${label}</td><td style="padding:6px 0;font-size:15px;font-weight:600;color:#1c1b29;">${esc(value)}</td></tr>`;
  const steps = name ? '' : `
      <tr><td style="padding-top:20px;font-size:15px;font-weight:700;color:#1c1b29;">New to Chat Net? Join in 4 steps</td></tr>
      <tr><td style="padding-top:8px;font-size:14px;line-height:1.7;color:#3f3d52;">
        1. Open <a href="${esc(site)}" style="color:#3d47d6;">${esc(site.replace(/^https?:\/\//, ''))}</a> and tap <b>Create account</b>.<br>
        2. Sign up with this email address (or Google) and enter the code we email you.<br>
        3. Click the <b>Join meeting</b> button above (or open <b>Meet → Join</b> and type the meeting ID).<br>
        4. Enter the passcode, allow your camera and microphone, and wait for the host to let you in.
      </td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#efedf8;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
    <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:24px;padding:30px;color:#1c1b29;">
      <tr><td style="font-size:22px;font-weight:700;">${name ? `Hi ${esc(name)}, you're invited!` : 'Hello! You’re invited to a meeting 👋'}</td></tr>
      <tr><td style="padding-top:10px;font-size:15px;color:#3f3d52;"><b>${esc(by)}</b> invited you to a Chat Net video meeting.</td></tr>
      <tr><td style="padding-top:16px;"><table cellpadding="0" cellspacing="0" width="100%">
        ${row('Meeting', m.title)}${row('When', when)}${row('Meeting ID', m.code)}${m.passcode ? row('Passcode', m.passcode) : ''}
      </table></td></tr>
      <tr><td style="padding-top:22px;"><a href="${esc(link)}" style="display:inline-block;background:#5462f5;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Join meeting</a></td></tr>${steps}
      <tr><td style="padding-top:22px;font-size:12px;color:#6a6880;">If you weren't expecting this, you can ignore this email.</td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `${name ? `Hi ${name}, you're invited!` : 'Hello! You’re invited to a meeting.'}\n\n${by} invited you to a Chat Net video meeting.\n\nMeeting: ${m.title}\nWhen: ${when}\nMeeting ID: ${m.code}${m.passcode ? `\nPasscode: ${m.passcode}` : ''}\nJoin: ${link}${name ? '' : `\n\nNew to Chat Net?\n1. Open ${site} and tap Create account.\n2. Sign up with this email (or Google) and enter the code we email you.\n3. Open the join link above (or Meet -> Join and type the meeting ID).\n4. Enter the passcode, allow camera and microphone, and wait for the host to let you in.`}`;
  return { subject: `${by} invited you to “${m.title}” on Chat Net`, html, text };
}

router.post('/:code/email', safe(async (req, res) => {
  const m = await findByCode(req.params.code);
  if (!m || m.cancelled || m.endedAt) return res.status(404).json({ error: 'Meeting not found.' });
  if (!isHost(m, req.userId)) return res.status(403).json({ error: 'Only the host or a co-host can send invites.' });
  if (!emailReady()) return res.status(503).json({ error: 'Email isn’t set up on the server yet.' });
  const list = [...new Set(String(req.body.emails || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const bad = list.filter((e) => !EMAIL_RE.test(e));
  if (!list.length) return res.status(400).json({ error: 'Type at least one email address.' });
  if (bad.length) return res.status(400).json({ error: `These don’t look like email addresses: ${bad.slice(0, 3).join(', ')}` });
  if (list.length > 20) return res.status(400).json({ error: 'You can invite up to 20 emails at a time.' });
  const day = `${req.userId}:${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)}`;
  if ((sentToday.get(day) || 0) + list.length > PER_DAY) return res.status(429).json({ error: `You can send up to ${PER_DAY} invite emails a day.` });

  const me = await User.findById(req.userId).select('name').lean();
  const site = `${req.protocol}://${req.get('host')}`;
  const link = `${site}/meet/${m.code}${m.passcode ? `?pwd=${m.passcode}` : ''}`;
  const users = await User.find({ email: { $in: list } }).select('name email').lean();
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const sent = []; const failed = [];
  for (const email of list) {
    const u = byEmail.get(email);
    try {
      await sendMail({ to: email, ...inviteEmail({ name: u?.name, by: me?.name || 'Someone', m, link, site }) });
      sent.push(email);
    } catch (err) { console.error('meet invite email failed:', email, err.message); failed.push(email); }
  }
  sentToday.set(day, (sentToday.get(day) || 0) + sent.length);
  // Registered people become invitees (reminder + no passcode needed)
  const ids = users.filter((u) => sent.includes(u.email) && String(u._id) !== String(req.userId)).map((u) => u._id);
  if (ids.length) await Meet.updateOne({ _id: m._id }, { $addToSet: { invitees: { $each: ids } } });
  res.json({ sent, failed });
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
