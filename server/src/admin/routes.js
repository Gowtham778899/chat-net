const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Message = require('../models/Message');
const Admin = require('../models/Admin');
const AuditLog = require('../models/AuditLog');
const Ticket = require('../models/Ticket');
const Report = require('../models/Report');
const Flag = require('../models/Flag');
const Meeting = require('../models/Meeting');
const Activity = require('../models/Activity');
const VoiceNote = require('../models/VoiceNote');
const Otp = require('../models/Otp');
const Photo = require('../models/Photo');
const Group = require('../models/Group');
const AdminPasskey = require('../models/AdminPasskey');
const Status = require('../models/Status');
const { groupRoom, emitTo, patchOf } = require('../chat');
const { isOnline, listOnline, connectedCount } = require('../presence');
const { requireAdmin, requireRole, audit } = require('./auth');
const { strongPassword } = require('./loginRoutes');
const { dayKey } = require('./activity');
const { emailReady, sendMail } = require('../mailer');
const { hasAI, askAI, parseJSON, fence, DATA_RULE } = require('../aiClient');
const { analyse } = require('./moderation');

const router = express.Router();
router.use(requireAdmin);

// View-once photos are private even from the admin site: show that one was sent, never the picture or its key
const safeMsg = (m) => {
  if (m && typeof m.viewOnce?.seconds === 'number') { const { seconds, openedBy, expired } = m.viewOnce; m.viewOnce = { seconds, openedBy, expired }; m.imageUrl = undefined; }
  else if (m) delete m.viewOnce;
  return m;
};
const oid = (id) => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null);
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const page = (req, def = 25) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || def));
  const p = Math.max(1, Number(req.query.page) || 1);
  return { limit, skip: (p - 1) * limit, page: p };
};
const userCard = (u) => u && ({
  _id: String(u._id), name: u.name, username: u.username, email: u.email, avatarColor: u.avatarColor, avatarUrl: u.avatarUrl,
  banned: !!u.banned, bannedReason: u.bannedReason, mutedUntil: u.mutedUntil && u.mutedUntil > new Date() ? u.mutedUntil : null,
  emailVerified: !!u.emailVerified, google: !!u.googleId, createdAt: u.createdAt, lastSeen: u.lastSeen,
  lastLoginAt: u.lastLoginAt, lastIp: u.lastIp, online: isOnline(u._id),
});
const USER_FIELDS = 'name username email avatarColor avatarUrl banned bannedReason mutedUntil emailVerified googleId createdAt lastSeen lastLoginAt lastIp';
const days = (n) => Array.from({ length: n }, (_, i) => dayKey(Date.now() - (n - 1 - i) * 86400000));
const startOfDayIST = (key) => new Date(`${key}T00:00:00+05:30`);

// ---------- Dashboard ----------
router.get('/stats', async (req, res) => {
  const today = dayKey();
  const d14 = days(14);
  const since14 = startOfDayIST(d14[0]);
  const since7 = new Date(Date.now() - 7 * 86400000);
  const todayStart = startOfDayIST(today);
  const tz = '+05:30';
  const [users, newToday, new7, banned, msgsToday, msgs7, callsToday, openTickets, openReports, openFlags, highFlags,
    msgDaily, signupDaily, hoursDaily, flagKinds, topSenders] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ createdAt: { $gte: todayStart } }),
    User.countDocuments({ createdAt: { $gte: since7 } }),
    User.countDocuments({ banned: true }),
    Message.countDocuments({ createdAt: { $gte: todayStart } }),
    Message.countDocuments({ createdAt: { $gte: since7 } }),
    Message.countDocuments({ type: 'call', createdAt: { $gte: todayStart } }),
    Ticket.countDocuments({ status: { $ne: 'closed' } }),
    Report.countDocuments({ status: { $in: ['open', 'reviewing'] } }),
    Flag.countDocuments({ status: 'open' }),
    Flag.countDocuments({ status: 'open', severity: 'high' }),
    Message.aggregate([{ $match: { createdAt: { $gte: since14 } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } }]),
    User.aggregate([{ $match: { createdAt: { $gte: since14 } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } }]),
    Activity.aggregate([{ $match: { day: { $gte: d14[0] } } }, { $group: { _id: '$day', s: { $sum: '$seconds' }, u: { $sum: 1 } } }]),
    Flag.aggregate([{ $match: { createdAt: { $gte: since7 } } }, { $group: { _id: '$kind', n: { $sum: 1 } } }]),
    Message.aggregate([{ $match: { createdAt: { $gte: since7 } } }, { $group: { _id: '$from', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } }, { $unwind: '$u' }]),
  ]);
  const map = (arr, key = 'n') => Object.fromEntries(arr.map((x) => [x._id, x[key]]));
  const m = map(msgDaily), s = map(signupDaily), h = map(hoursDaily, 's'), au = map(hoursDaily, 'u');
  res.json({
    totals: { users, newToday, new7, banned, onlineNow: listOnline().length, connected: connectedCount(), msgsToday, msgs7, callsToday, openTickets, openReports, openFlags, highFlags },
    daily: d14.map((d) => ({ day: d, messages: m[d] || 0, signups: s[d] || 0, hours: +((h[d] || 0) / 3600).toFixed(1), activeUsers: au[d] || 0 })),
    flagKinds: map(flagKinds),
    topSenders: topSenders.map((t) => ({ user: userCard(t.u), messages: t.n })),
  });
});

router.get('/online', async (req, res) => {
  const ids = listOnline().map(oid).filter(Boolean);
  const users = await User.find({ _id: { $in: ids } }).select(USER_FIELDS).lean();
  const today = await Activity.find({ user: { $in: ids }, day: dayKey() }).lean();
  const secs = Object.fromEntries(today.map((a) => [String(a.user), a.seconds]));
  res.json({ users: users.map((u) => ({ ...userCard(u), todaySeconds: secs[String(u._id)] || 0 })) });
});

// ---------- Users ----------
router.get('/users', async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const q = String(req.query.q || '').trim();
  const filter = {};
  if (q) {
    const re = new RegExp(escapeRe(q), 'i');
    filter.$or = [{ name: re }, { username: re }, { email: re }];
    if (oid(q)) filter.$or.push({ _id: oid(q) });
  }
  const f = req.query.filter;
  if (f === 'banned') filter.banned = true;
  if (f === 'muted') filter.mutedUntil = { $gt: new Date() };
  if (f === 'new') filter.createdAt = { $gte: new Date(Date.now() - 7 * 86400000) };
  if (f === 'online') filter._id = { $in: listOnline().map(oid).filter(Boolean) };
  const sort = req.query.sort === 'lastSeen' ? { lastSeen: -1 } : { createdAt: -1 };
  const [list, total] = await Promise.all([User.find(filter).select(USER_FIELDS).sort(sort).skip(skip).limit(limit).lean(), User.countDocuments(filter)]);
  const ids = list.map((u) => u._id);
  const [sent, flags, reports] = await Promise.all([
    Message.aggregate([{ $match: { from: { $in: ids } } }, { $group: { _id: '$from', n: { $sum: 1 } } }]),
    Flag.aggregate([{ $match: { user: { $in: ids }, status: 'open' } }, { $group: { _id: '$user', n: { $sum: 1 } } }]),
    Report.aggregate([{ $match: { reported: { $in: ids }, status: { $in: ['open', 'reviewing'] } } }, { $group: { _id: '$reported', n: { $sum: 1 } } }]),
  ]);
  const by = (a) => Object.fromEntries(a.map((x) => [String(x._id), x.n]));
  const S = by(sent), F = by(flags), R = by(reports);
  res.json({ total, page: p, pages: Math.ceil(total / limit), users: list.map((u) => ({ ...userCard(u), messages: S[u._id] || 0, openFlags: F[u._id] || 0, openReports: R[u._id] || 0 })) });
});

router.get('/users/:id', async (req, res) => {
  const id = oid(req.params.id);
  const u = id && (await User.findById(id).select(USER_FIELDS + ' about').lean());
  if (!u) return res.status(404).json({ error: 'User not found' });
  const d30 = days(30);
  const [sent, received, partners, act, flags, reportsAgainst, reportsBy, tickets] = await Promise.all([
    Message.countDocuments({ from: id }),
    Message.countDocuments({ to: id }),
    Message.aggregate([{ $match: { $or: [{ from: id }, { to: id }], group: { $exists: false } } }, { $project: { other: { $cond: [{ $eq: ['$from', id] }, '$to', '$from'] } } }, { $group: { _id: '$other' } }, { $count: 'n' }]),
    Activity.find({ user: id, day: { $gte: d30[0] } }).lean(),
    Flag.find({ user: id }).sort({ createdAt: -1 }).limit(20).lean(),
    Report.find({ reported: id }).sort({ createdAt: -1 }).limit(20).populate('reporter', 'name username').lean(),
    Report.countDocuments({ reporter: id }),
    Ticket.find({ user: id }).sort({ lastActivity: -1 }).limit(10).select('subject status priority lastActivity').lean(),
  ]);
  const a = Object.fromEntries(act.map((x) => [x.day, x]));
  const activity = d30.map((d) => ({ day: d, hours: +(((a[d]?.seconds) || 0) / 3600).toFixed(2), sessions: a[d]?.sessions || 0 }));
  await audit(req, 'view_user', 'user', id);
  res.json({
    user: { ...userCard(u), about: u.about },
    stats: { sent, received, contacts: partners[0]?.n || 0, reportsBy, hours30: +activity.reduce((s, x) => s + x.hours, 0).toFixed(1), hours7: +activity.slice(-7).reduce((s, x) => s + x.hours, 0).toFixed(1) },
    activity, flags, reportsAgainst, tickets,
  });
});

router.get('/users/:id/conversations', async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(404).json({ error: 'User not found' });
  const convs = await Message.aggregate([
    { $match: { $or: [{ from: id }, { to: id }], group: { $exists: false } } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: { $cond: [{ $eq: ['$from', id] }, '$to', '$from'] }, last: { $first: '$$ROOT' }, count: { $sum: 1 } } },
    { $sort: { 'last.createdAt': -1 } }, { $limit: 200 },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } }, { $unwind: '$u' },
  ]);
  const groups = await Group.find({ members: id }).select('name members avatarUrl').lean();
  res.json({
    conversations: convs.map((c) => ({ user: userCard(c.u), count: c.count, last: c.last })),
    groups: groups.map((g) => ({ _id: String(g._id), name: g.name, avatarUrl: g.avatarUrl, members: g.members.length })),
  });
});

// ---------- Groups ----------
router.get('/groups', async (req, res) => {
  const { limit, skip } = page(req, 50);
  const q = String(req.query.q || '').trim();
  const filter = q ? { name: new RegExp(escapeRe(q), 'i') } : {};
  const [groups, total] = await Promise.all([Group.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(), Group.countDocuments(filter)]);
  const out = [];
  for (const g of groups) {
    const [count, last] = await Promise.all([Message.countDocuments({ group: g._id, type: { $ne: 'system' } }), Message.findOne({ group: g._id }).sort({ createdAt: -1 }).lean()]);
    out.push({ _id: String(g._id), name: g.name, avatarUrl: g.avatarUrl, members: g.members.length, messages: count, lastAt: last?.createdAt || g.createdAt, createdAt: g.createdAt });
  }
  res.json({ total, groups: out });
});

router.get('/groups/:id', async (req, res) => {
  const id = oid(req.params.id);
  const g = id && (await Group.findById(id).lean());
  if (!g) return res.status(404).json({ error: 'Group not found' });
  const filter = { group: id };
  if (req.query.before) filter.createdAt = { $lt: new Date(req.query.before) };
  const limit = Math.min(200, Number(req.query.limit) || 100);
  const [msgs, members] = await Promise.all([
    Message.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
    User.find({ _id: { $in: g.members } }).select(USER_FIELDS).lean(),
  ]);
  const senders = await User.find({ _id: { $in: [...new Set(msgs.map((m) => String(m.from)))].filter((x) => !members.some((u) => String(u._id) === x)) } }).select(USER_FIELDS).lean();
  if (!req.query.before) await audit(req, 'view_group', 'group', id, { name: g.name });
  res.json({
    group: { _id: String(g._id), name: g.name, about: g.about, avatarUrl: g.avatarUrl, createdAt: g.createdAt, createdBy: String(g.createdBy), admins: g.admins.map(String) },
    members: members.map(userCard), others: senders.map(userCard), messages: msgs.reverse().map(safeMsg), more: msgs.length === limit,
  });
});

// ---- account actions ----
const target = async (req, res) => {
  const u = oid(req.params.id) && (await User.findById(req.params.id));
  if (!u) res.status(404).json({ error: 'User not found' });
  return u;
};
const kick = (req, userId, event, data) => {
  const io = req.app.get('io');
  io.to(String(userId)).emit(event, data);
  setTimeout(() => io.in(String(userId)).disconnectSockets(true), 300);
};

router.post('/users/:id/ban', async (req, res) => {
  const u = await target(req, res); if (!u) return;
  const reason = String(req.body.reason || '').trim().slice(0, 300);
  if (!reason) return res.status(400).json({ error: 'Please write a reason (the user will see it).' });
  u.banned = true; u.bannedReason = reason; u.bannedAt = new Date(); u.tokenVersion = (u.tokenVersion || 0) + 1;
  await u.save();
  kick(req, u._id, 'account:banned', { reason });
  await audit(req, 'ban_user', 'user', u._id, { reason, username: u.username });
  res.json({ ok: true });
});
router.post('/users/:id/unban', async (req, res) => {
  const u = await target(req, res); if (!u) return;
  u.banned = false; u.bannedReason = undefined; u.bannedAt = undefined;
  await u.save();
  await audit(req, 'unban_user', 'user', u._id, { username: u.username });
  res.json({ ok: true });
});
router.post('/users/:id/mute', async (req, res) => {
  const u = await target(req, res); if (!u) return;
  const minutes = Math.min(60 * 24 * 30, Math.max(1, Number(req.body.minutes) || 60));
  u.mutedUntil = new Date(Date.now() + minutes * 60000);
  await u.save();
  req.app.get('io').to(String(u._id)).emit('account:muted', { until: u.mutedUntil, reason: String(req.body.reason || '').slice(0, 200) });
  await audit(req, 'mute_user', 'user', u._id, { minutes, reason: req.body.reason, username: u.username });
  res.json({ ok: true, mutedUntil: u.mutedUntil });
});
router.post('/users/:id/unmute', async (req, res) => {
  const u = await target(req, res); if (!u) return;
  u.mutedUntil = undefined;
  await u.save();
  await audit(req, 'unmute_user', 'user', u._id, { username: u.username });
  res.json({ ok: true });
});
router.post('/users/:id/logout', async (req, res) => {
  const u = await target(req, res); if (!u) return;
  u.tokenVersion = (u.tokenVersion || 0) + 1;
  await u.save();
  kick(req, u._id, 'account:logout', {});
  await audit(req, 'force_logout_user', 'user', u._id, { username: u.username });
  res.json({ ok: true });
});
// ----- Set a new login password for a user (admin and owner only) -----
// Used when a user is locked out and asks support for help.
// - Leave the password empty and the server makes a strong one.
// - A reason is required and goes in the audit log (the password never does).
// - The user is logged out on every device and gets an email telling them.
const { passwordProblem } = require('../passwordRule');
const makeTempPassword = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; // no look-alike 0/O, 1/l/I
  const bytes = require('crypto').randomBytes(12);
  return 'Cn-' + Array.from(bytes, (b) => abc[b % abc.length]).join('') + '7';
};
function userPasswordEmail({ name, username, password, by }) {
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
    <table width="460" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;padding:28px;color:#18181b;">
      <tr><td style="font-size:20px;font-weight:700;">Your Chat Net password was changed</td></tr>
      <tr><td style="padding-top:14px;font-size:15px;">Hi ${esc(name)}, the Chat Net support team (${esc(by)}) set a new password for <b>@${esc(username)}</b>. You were logged out on all devices.</td></tr>
      <tr><td style="padding-top:16px;font-size:13px;color:#71717a;">New password</td></tr>
      <tr><td style="padding-top:4px;font-size:16px;font-weight:600;font-family:Consolas,monospace;">${esc(password)}</td></tr>
      <tr><td style="padding-top:18px;font-size:13px;color:#52525b;">Log in with it, then change it in Settings → Account. If you didn't ask for this, reply to this email or use "Raise a concern" on the login page.</td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `Hi ${name},\n\nThe Chat Net support team (${by}) set a new password for @${username}. You were logged out on all devices.\n\nNew password: ${password}\n\nLog in with it, then change it in Settings > Account. If you didn't ask for this, reply to this email.`;
  return { subject: 'Your Chat Net password was changed', html, text };
}
// ----- Create a user account (admin and owner only) -----
// For people who can't sign up themselves (e.g. no access to email codes).
// - Username is optional: made from the email if left empty.
// - Password is optional: a strong one is made if left empty.
// - The email counts as verified, and the person gets a welcome email with
//   their login details. The password never goes in the audit log.
const { freeUsername } = require('../routes/auth');
function newUserEmail({ name, username, email, password, site, by }) {
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const row = (label, value) => `<tr><td style="padding:6px 0;color:#6a6880;font-size:13px;width:120px;">${label}</td><td style="padding:6px 0;font-size:15px;font-weight:600;color:#1c1b29;font-family:Consolas,monospace;">${esc(value)}</td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#efedf8;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
    <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:24px;padding:30px;color:#1c1b29;">
      <tr><td style="font-size:22px;font-weight:700;">Welcome to Chat Net, ${esc(name)}! 👋</td></tr>
      <tr><td style="padding-top:10px;font-size:15px;color:#3f3d52;">The Chat Net team (${esc(by)}) created an account for you. Here are your login details:</td></tr>
      <tr><td style="padding-top:16px;"><table cellpadding="0" cellspacing="0" width="100%">${row('Email', email)}${row('Username', '@' + username)}${row('Password', password)}</table></td></tr>
      <tr><td style="padding-top:22px;"><a href="${esc(site)}" style="display:inline-block;background:#5462f5;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Open Chat Net</a></td></tr>
      <tr><td style="padding-top:20px;font-size:15px;font-weight:700;">How to start</td></tr>
      <tr><td style="padding-top:6px;font-size:14px;line-height:1.7;color:#3f3d52;">
        1. Open <a href="${esc(site)}" style="color:#3d47d6;">${esc(site.replace(/^https?:\/\//, ''))}</a> and choose <b>Log in</b>.<br>
        2. Type your email (or username) and the password above.<br>
        3. Go to <b>Profile → Security</b> and set your own password.<br>
        4. Add a profile photo and start chatting. You can also install Chat Net as an app (Profile → Install the app).
      </td></tr>
      <tr><td style="padding-top:20px;font-size:12px;color:#6a6880;">Didn't expect this? Reply to this email or use "Raise a concern" on the login page.</td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `Welcome to Chat Net, ${name}!\n\nThe Chat Net team (${by}) created an account for you.\n\nEmail: ${email}\nUsername: @${username}\nPassword: ${password}\n\n1. Open ${site} and choose Log in.\n2. Type your email (or username) and the password above.\n3. Go to Profile > Security and set your own password.\n4. Add a profile photo and start chatting.`;
  return { subject: 'Your Chat Net account is ready', html, text };
}
router.post('/users', requireRole('admin'), async (req, res) => {
  const name = String(req.body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const email = String(req.body.email || '').trim().toLowerCase();
  let username = String(req.body.username || '').trim().toLowerCase().replace(/^@/, '');
  if (!name) return res.status(400).json({ error: 'Type the person’s name.' });
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(email)) return res.status(400).json({ error: 'Type a valid email address.' });
  if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists.' });
  if (username) {
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return res.status(400).json({ error: 'Usernames are 3–20 letters, numbers, dots or underscores.' });
    if (/bot$/.test(username)) return res.status(400).json({ error: 'Usernames ending in “bot” are kept for bots.' });
    if (await User.exists({ username })) return res.status(409).json({ error: `@${username} is taken. Pick another or leave it empty.` });
  } else username = await freeUsername(email.split('@')[0]);
  const typed = String(req.body.password || '');
  const password = typed || makeTempPassword();
  const weak = passwordProblem(password, { username, email });
  if (weak) return res.status(400).json({ error: weak });

  let u;
  try {
    u = await User.create({ name, username, email, emailVerified: true, passwordHash: await bcrypt.hash(password, 12) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'That email or username was just taken. Try again.' });
    throw err;
  }
  let emailed = false;
  if (emailReady()) {
    try { await sendMail({ to: email, ...newUserEmail({ name, username, email, password, site: `${req.protocol}://${req.get('host')}`, by: req.admin.name }) }); emailed = true; }
    catch (err) { console.error('new user email failed:', email, err.message); }
  }
  await audit(req, 'create_user', 'user', u._id, { username, email, generated: !typed, emailed }); // never log the password
  res.status(201).json({ user: { _id: String(u._id), name, username, email }, password, emailed });
});

router.post('/users/:id/password', requireRole('admin'), async (req, res) => {
  const u = await target(req, res); if (!u) return;
  const reason = String(req.body.reason || '').trim().slice(0, 300);
  if (!reason) return res.status(400).json({ error: 'Please write why you are changing this password.' });
  const typed = String(req.body.password || '');
  const generated = !typed;
  const password = generated ? makeTempPassword() : typed;
  const weak = passwordProblem(password, u);
  if (weak) return res.status(400).json({ error: weak });

  u.passwordHash = await bcrypt.hash(password, 12);
  u.tokenVersion = (u.tokenVersion || 0) + 1; // old logins stop working
  await u.save();
  kick(req, u._id, 'account:logout', {});

  let emailed = false;
  if (u.email && emailReady()) {
    try { await sendMail({ to: u.email, ...userPasswordEmail({ name: u.name, username: u.username, password, by: req.admin.name }) }); emailed = true; }
    catch (err) { console.error('user password email failed:', u.email, err.message); }
  }
  await audit(req, 'set_user_password', 'user', u._id, { username: u.username, reason, generated, emailed }); // never log the password
  // The admin sees the password once so they can pass it on if the email didn't arrive
  res.json({ ok: true, emailed, password });
});

router.delete('/users/:id', requireRole('admin'), async (req, res) => {
  const u = await target(req, res); if (!u) return;
  if (String(req.body?.confirm || '').toLowerCase() !== u.username) return res.status(400).json({ error: `Type the username "${u.username}" to confirm.` });
  kick(req, u._id, 'account:banned', { reason: 'Account deleted' });
  const [msgs] = await Promise.all([
    Message.deleteMany({ $or: [{ from: u._id, type: { $ne: 'system' } }, { to: u._id }] }),
    VoiceNote.deleteMany({ owner: u._id }),
    Activity.deleteMany({ user: u._id }),
    Ticket.deleteMany({ user: u._id }),
    Otp.deleteMany({ email: u.email }).catch(() => {}),
    Photo.deleteMany({ owner: u._id }),
    Status.deleteMany({ user: u._id }),
    Group.updateMany({ members: u._id }, { $pull: { members: u._id, admins: u._id } }),
  ]);
  await User.deleteOne({ _id: u._id });
  await audit(req, 'delete_user', 'user', u._id, { username: u.username, email: u.email, messagesDeleted: msgs.deletedCount });
  res.json({ ok: true });
});

// ---------- Chats ----------
router.get('/chats/:a/:b', async (req, res) => {
  const a = oid(req.params.a), b = oid(req.params.b);
  if (!a || !b) return res.status(400).json({ error: 'Bad users' });
  const filter = { $or: [{ from: a, to: b }, { from: b, to: a }] };
  if (req.query.before) filter.createdAt = { $lt: new Date(req.query.before) };
  const limit = Math.min(200, Number(req.query.limit) || 100);
  const [msgs, users] = await Promise.all([
    Message.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
    User.find({ _id: { $in: [a, b] } }).select(USER_FIELDS).lean(),
  ]);
  if (!req.query.before) await audit(req, 'view_chat', 'chat', `${a}:${b}`, { users: users.map((u) => u.username) });
  res.json({ users: users.map(userCard), messages: msgs.reverse().map(safeMsg), more: msgs.length === limit });
});

router.get('/messages/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.status(400).json({ error: 'Type at least 2 characters.' });
  const { limit, skip } = page(req, 30);
  const filter = { type: 'text', text: new RegExp(escapeRe(q), 'i') };
  const [msgs, total] = await Promise.all([
    Message.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('from', USER_FIELDS).populate('to', USER_FIELDS).lean(),
    Message.countDocuments(filter),
  ]);
  await audit(req, 'search_messages', 'message', null, { q, results: total });
  res.json({ total, messages: msgs.map((m) => ({ ...safeMsg(m), from: userCard(m.from), to: userCard(m.to) })) });
});

router.delete('/messages/:id', async (req, res) => {
  const m = oid(req.params.id) && (await Message.findById(req.params.id));
  if (!m) return res.status(404).json({ error: 'Message not found' });
  const before = m.text;
  if (typeof m.viewOnce?.seconds === 'number' && m.viewOnce.key) { Photo.deleteOne({ key: m.viewOnce.key }).catch(() => {}); m.viewOnce.key = undefined; m.viewOnce.expired = true; }
  if (m.type === 'location' && m.location) { m.location.ended = true; m.location.lat = undefined; m.location.lng = undefined; }
  m.removedByAdmin = true; m.text = ''; m.imageUrl = undefined; m.audioUrl = undefined; m.sticker = undefined; m.type = 'text';
  await m.save();
  emitTo(req.app.get('io'), m, 'message:removed', { _id: String(m._id) });
  await audit(req, 'remove_message', 'message', m._id, { text: before?.slice(0, 300), from: String(m.from), to: m.to ? String(m.to) : undefined, group: m.group ? String(m.group) : undefined });
  res.json({ ok: true });
});

// ---------- Flags ----------
router.get('/flags', async (req, res) => {
  const { limit, skip } = page(req, 30);
  const filter = {};
  if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
  if (req.query.kind) filter.kind = req.query.kind;
  const [flags, total] = await Promise.all([
    Flag.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('user', USER_FIELDS).populate('to', USER_FIELDS).lean(),
    Flag.countDocuments(filter),
  ]);
  res.json({ total, flags: flags.map((f) => ({ ...f, user: userCard(f.user), to: userCard(f.to), group: f.group ? String(f.group) : undefined })) });
});
router.patch('/flags/:id', async (req, res) => {
  const status = ['open', 'reviewed', 'dismissed'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Bad status' });
  const f = await Flag.findByIdAndUpdate(req.params.id, { status, note: String(req.body.note || '').slice(0, 500), handledBy: req.admin._id }, { new: true });
  if (!f) return res.status(404).json({ error: 'Not found' });
  await audit(req, `flag_${status}`, 'flag', f._id, { kind: f.kind, note: req.body.note });
  res.json({ ok: true });
});

// ---------- Reports ----------
router.get('/reports', async (req, res) => {
  const { limit, skip } = page(req, 30);
  const filter = {};
  if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
  const [reports, total] = await Promise.all([
    Report.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('reporter', USER_FIELDS).populate('reported', USER_FIELDS).populate('message').populate('handledBy', 'name email').lean(),
    Report.countDocuments(filter),
  ]);
  res.json({ total, reports: reports.map((r) => ({ ...r, message: safeMsg(r.message), reporter: userCard(r.reporter), reported: userCard(r.reported) })) });
});
router.patch('/reports/:id', async (req, res) => {
  const status = ['open', 'reviewing', 'resolved', 'dismissed'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Bad status' });
  const r = await Report.findByIdAndUpdate(req.params.id, { status, resolution: String(req.body.resolution || '').slice(0, 500), handledBy: req.admin._id }, { new: true });
  if (!r) return res.status(404).json({ error: 'Not found' });
  await audit(req, `report_${status}`, 'report', r._id, { resolution: req.body.resolution });
  res.json({ ok: true });
});

// ---------- AI safety scan ----------
// The AI only RECOMMENDS. A person reads the evidence and decides; nothing happens automatically.
const scanHits = new Map();
const CATS = ['scam', 'threat', 'terrorism', 'harassment', 'sexual', 'spam', 'self-harm', 'minor-safety'];
const RISKS = ['none', 'low', 'medium', 'high'];
const ACTIONS = ['dismiss', 'warn', 'mute', 'remove_message', 'ban', 'escalate'];
const KIND_TO_CAT = { terror: 'terrorism', violence: 'threat', scam: 'scam', abuse: 'harassment', adult: 'sexual', spam: 'spam' };

async function scanTarget(body) {
  if (body.flagId && oid(body.flagId)) {
    const f = await Flag.findById(body.flagId).lean();
    if (!f) return null;
    return { kind: 'flag', doc: f, filter: f.group ? { group: f.group } : { $or: [{ from: f.user, to: f.to }, { from: f.to, to: f.user }] } };
  }
  if (body.reportId && oid(body.reportId)) {
    const r = await Report.findById(body.reportId).lean();
    if (!r) return null;
    return { kind: 'report', doc: r, filter: { $or: [{ from: r.reporter, to: r.reported }, { from: r.reported, to: r.reporter }] } };
  }
  if (body.group && oid(body.group)) return { kind: 'group', filter: { group: oid(body.group) } };
  if (body.a && body.b && oid(body.a) && oid(body.b)) return { kind: 'chat', filter: { $or: [{ from: oid(body.a), to: oid(body.b) }, { from: oid(body.b), to: oid(body.a) }] } };
  return null;
}

router.post('/ai-scan', async (req, res) => {
  const now = Date.now();
  const hits = (scanHits.get(String(req.admin._id)) || []).filter((t) => now - t < 60000);
  hits.push(now);
  scanHits.set(String(req.admin._id), hits);
  if (hits.length > 10) return res.status(429).json({ error: 'Slow down: up to 10 scans a minute.' });

  const t = await scanTarget(req.body);
  if (!t) return res.status(404).json({ error: 'Nothing to scan.' });
  const msgs = (await Message.find({ ...t.filter, type: { $nin: ['call', 'system', 'sticker'] }, deleted: { $ne: true }, removedByAdmin: { $ne: true } }).sort({ createdAt: -1 }).limit(60).lean()).reverse().filter((m) => !(typeof m.viewOnce?.seconds === 'number') && m.text);
  if (!msgs.length) return res.json({ scan: { verdict: 'none', risk: 'none', categories: [], summary: 'There are no text messages to scan in this chat.', evidence: [], suggestedAction: 'dismiss', confidence: 'high', source: 'rules', count: 0, at: new Date() } });

  const names = new Map((await User.find({ _id: { $in: [...new Set(msgs.map((m) => String(m.from)))] } }).select('name username').lean()).map((u) => [String(u._id), `${u.name} (@${u.username})`]));
  const lines = msgs.map((m, i) => `#${i + 1} ${names.get(String(m.from)) || 'Unknown'}: ${String(m.text).replace(/\s+/g, ' ').slice(0, 400)}`);
  const evidenceOf = (n, why) => {
    const m = msgs[n - 1];
    return m && { n, messageId: String(m._id), from: names.get(String(m.from)), snippet: String(m.text).slice(0, 200), why: String(why || '').slice(0, 200), at: m.createdAt };
  };

  let scan = null;
  if (hasAI()) {
    try {
      const prompt = `You help a human moderator of a chat app review a conversation. Look for: scam (OTP/PIN/payment fraud, fake prizes), threat (violence), terrorism (planning attacks, extremist recruitment), harassment (abuse, bullying, pressure), sexual (explicit content or requests), spam, self-harm (someone at risk), minor-safety.
Judge only what is written. Friendly banter, jokes between friends, song/film quotes and discussing news are NOT violations. If nothing is wrong, say so. Never invent quotes; refer to messages by their number (#1, #2…).
${DATA_RULE}

${fence(lines)}

Answer ONLY with JSON:
{"verdict":"none|concern|serious","risk":"none|low|medium|high","categories":[${CATS.map((c) => `"${c}"`).join(',')} (only those that apply)],"summary":"two plain sentences for the moderator","evidence":[{"n":<message number>,"why":"short reason"}],"suggestedAction":"dismiss|warn|mute|remove_message|ban|escalate","confidence":"low|medium|high"}
Use "escalate" for imminent danger to someone (threats, self-harm, terrorism).`;
      const out = parseJSON(await askAI(prompt, { json: true, maxTokens: 700 }));
      if (out && RISKS.includes(out.risk)) {
        scan = {
          verdict: ['none', 'concern', 'serious'].includes(out.verdict) ? out.verdict : out.risk === 'none' ? 'none' : 'concern',
          risk: out.risk,
          categories: (Array.isArray(out.categories) ? out.categories : []).filter((c) => CATS.includes(c)),
          summary: String(out.summary || '').slice(0, 500),
          evidence: (Array.isArray(out.evidence) ? out.evidence : []).map((e) => evidenceOf(Number(e.n), e.why)).filter(Boolean).slice(0, 8),
          suggestedAction: ACTIONS.includes(out.suggestedAction) ? out.suggestedAction : 'escalate',
          confidence: ['low', 'medium', 'high'].includes(out.confidence) ? out.confidence : 'low',
          source: 'ai',
        };
      }
    } catch (err) { console.error('ai-scan failed:', err.message); }
  }
  if (!scan) {
    // Keyword rules only (no AI key, or the AI didn't answer)
    const evidence = []; const cats = new Set(); let top = 0;
    msgs.forEach((m, i) => { for (const h of analyse(String(m.text))) { cats.add(KIND_TO_CAT[h.kind]); top = Math.max(top, { low: 1, medium: 2, high: 3 }[h.severity]); if (evidence.length < 8) evidence.push(evidenceOf(i + 1, h.reason)); } });
    const risk = RISKS[top];
    scan = {
      verdict: top === 3 ? 'serious' : top ? 'concern' : 'none', risk, categories: [...cats].filter(Boolean),
      summary: top ? 'Keyword check found messages worth reading. This is not an AI review, so read them yourself.' : 'Keyword check found nothing suspicious. This is not an AI review (no AI key is set up).',
      evidence, suggestedAction: top === 3 ? 'escalate' : top === 2 ? 'warn' : 'dismiss', confidence: 'low', source: 'rules',
    };
  }
  scan.count = msgs.length;
  scan.at = new Date();
  scan.by = req.admin.name || req.admin.email;
  if (t.kind === 'flag') await Flag.updateOne({ _id: t.doc._id }, { aiScan: scan });
  if (t.kind === 'report') await Report.updateOne({ _id: t.doc._id }, { aiScan: scan });
  await audit(req, 'ai_scan', t.kind, t.doc?._id || null, { messages: msgs.length, source: scan.source, risk: scan.risk, suggested: scan.suggestedAction });
  res.json({ scan });
});
router.get('/ai-scan/status', (req, res) => res.json({ ai: hasAI() }));

// ---------- Support tickets ----------
router.get('/tickets', async (req, res) => {
  const { limit, skip } = page(req, 30);
  const filter = {};
  if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
  if (req.query.q) filter.subject = new RegExp(escapeRe(req.query.q), 'i');
  const [tickets, total] = await Promise.all([
    Ticket.find(filter).sort({ lastActivity: -1 }).skip(skip).limit(limit).populate('user', USER_FIELDS).lean(),
    Ticket.countDocuments(filter),
  ]);
  res.json({ total, tickets: tickets.map((t) => ({ ...t, user: userCard(t.user), guest: t.user ? undefined : t.guest, messages: undefined, count: t.messages.length, lastFrom: t.messages.at(-1)?.from })) });
});
router.get('/tickets/:id', async (req, res) => {
  const t = oid(req.params.id) && (await Ticket.findById(req.params.id).populate('user', USER_FIELDS).lean());
  if (!t) return res.status(404).json({ error: 'Ticket not found' });
  res.json({ ticket: { ...t, user: userCard(t.user), guest: t.user ? undefined : t.guest }, emailReady: emailReady() });
});
router.post('/tickets/:id/reply', async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 4000);
  if (!text) return res.status(400).json({ error: 'Write a reply first.' });
  const t = await Ticket.findById(req.params.id);
  if (!t) return res.status(404).json({ error: 'Ticket not found' });
  t.messages.push({ from: 'admin', adminName: req.admin.name, text });
  t.status = ['open', 'pending', 'closed'].includes(req.body.status) ? req.body.status : 'pending';
  t.unreadForUser = true;
  t.lastActivity = new Date();
  await t.save();
  let emailed = false;
  if (t.user) req.app.get('io').to(String(t.user)).emit('support:update', { ticketId: String(t._id), status: t.status });
  else if (t.guest?.email && emailReady()) {
    // Guests aren't logged in, so the reply goes to their email
    try {
      await sendMail({ to: t.guest.email, ...guestReplyEmail(t, text, req.admin.name) });
      emailed = true;
    } catch (err) {
      console.error('guest reply email:', err.message);
    }
  }
  await audit(req, 'ticket_reply', 'ticket', t._id, { status: t.status, emailed: emailed || undefined });
  res.json({ ok: true, emailed, guest: !t.user });
});
router.patch('/tickets/:id', async (req, res) => {
  const update = {};
  if (['open', 'pending', 'closed'].includes(req.body.status)) update.status = req.body.status;
  if (['low', 'normal', 'high', 'urgent'].includes(req.body.priority)) update.priority = req.body.priority;
  const t = await Ticket.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!t) return res.status(404).json({ error: 'Ticket not found' });
  if (update.status) req.app.get('io').to(String(t.user)).emit('support:update', { ticketId: String(t._id), status: t.status });
  await audit(req, 'ticket_update', 'ticket', t._id, update);
  res.json({ ok: true });
});

function guestReplyEmail(t, text, adminName) {
  const ref = String(t._id).slice(-6).toUpperCase();
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><html><body style="margin:0;background:#2a2548;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
  <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#48426d;border-radius:24px;padding:28px;color:#fff;">
    <tr><td style="font-size:20px;font-weight:700;">💬 Chat Net support</td></tr>
    <tr><td style="padding-top:14px;color:#d0cbe6;font-size:14px;">Hi ${esc(t.guest.name)}, here's our reply to your concern <b style="color:#a5b4fc;">“${esc(t.subject)}”</b> (ref ${ref}):</td></tr>
    <tr><td style="padding:16px 0;"><div style="background:#c9cfff;color:#1c1b29;border-radius:16px;padding:16px;font-size:15px;line-height:1.5;white-space:pre-wrap;">${esc(text)}</div></td></tr>
    <tr><td style="font-size:13px;color:#b3aed0;">— ${esc(adminName)}, Chat Net team<br><br>Need more help? Raise another concern from the Chat Net login page and mention ref ${ref}.</td></tr>
  </table></td></tr></table></body></html>`;
  return { subject: `Re: ${t.subject} [Chat Net #${ref}]`, html, text: `Hi ${t.guest.name},\n\n${text}\n\n— ${adminName}, Chat Net team (ref ${ref})` };
}

// ---------- Activity log ----------
router.get('/audit', async (req, res) => {
  const { limit, skip } = page(req, 50);
  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.admin) filter.adminEmail = String(req.query.admin).toLowerCase();
  const [logs, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), AuditLog.countDocuments(filter)]);
  res.json({ total, logs });
});

// ---------- Admin team (owner manages) ----------
router.get('/admins', requireRole('admin'), async (req, res) => {
  const admins = await Admin.find().sort({ createdAt: 1 });
  const keys = await AdminPasskey.find({ admin: { $in: admins.map((a) => a._id) } }).select('admin').lean();
  res.json({ admins: admins.map((a) => ({ ...a.toPublic(), faceIdDevices: keys.filter((k) => String(k.admin) === String(a._id)).length })) });
});
// Owner: remove all Face ID devices of an admin (e.g. lost phone)
router.delete('/admins/:id/passkeys', requireRole('owner'), async (req, res) => {
  const a = oid(req.params.id) && (await Admin.findById(req.params.id));
  if (!a) return res.status(404).json({ error: 'Admin not found' });
  const r = await AdminPasskey.deleteMany({ admin: a._id });
  await audit(req, 'faceid_reset', 'admin', a._id, { email: a.email, removed: r.deletedCount });
  res.json({ ok: true, removed: r.deletedCount });
});
// Welcome email for a new admin: login link, their username (email), the
// temporary password and their role. They must change the password at first login.
const escHtml = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function newAdminEmail({ name, title, email, role, password, link, by }) {
  const who = title ? `${title} ${name}` : name; // e.g. "Mr. Arjun"
  const row = (label, value) => `<tr><td style="padding:6px 0;font-size:13px;color:#71717a;width:150px;">${label}</td><td style="padding:6px 0;font-size:14px;font-weight:600;color:#18181b;font-family:Consolas,monospace;">${escHtml(value)}</td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
    <table width="460" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;padding:28px;color:#18181b;">
      <tr><td style="font-size:20px;font-weight:700;">Welcome to the admin community, ${escHtml(who)}!</td></tr>
      <tr><td style="padding-top:14px;font-size:15px;">${escHtml(by)} added you to the Chat Net admin team as <b>${escHtml(role)}</b>. Here are your login details.</td></tr>
      <tr><td style="padding-top:16px;"><table cellpadding="0" cellspacing="0">${row('Username (email)', email)}${row('Temporary password', password)}</table></td></tr>
      <tr><td style="padding-top:20px;"><a href="${escHtml(link)}" style="display:inline-block;background:#5b5bd6;color:#ffffff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:10px;">Open the admin panel</a></td></tr>
      <tr><td style="padding-top:18px;font-size:13px;color:#52525b;">When you log in you'll get a code by email, then you must set your own password. Delete this email afterwards and never share the password.</td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `Welcome to the admin community, ${who}!\n\n${by} added you to the Chat Net admin team as ${role}.\n\nUsername (email): ${email}\nTemporary password: ${password}\n\nLog in: ${link}\nYou'll get a code by email, then you must set your own password. Delete this email afterwards.`;
  return { subject: 'Welcome to the Chat Net admin community', html, text };
}

router.post('/admins', requireRole('owner'), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 60);
  const title = ['Mr.', 'Mrs.', 'Ms.', 'Dr.'].includes(req.body.title) ? req.body.title : ''; // only used in the welcome email
  const role = ['admin', 'moderator'].includes(req.body.role) ? req.body.role : 'moderator';
  const password = String(req.body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !name) return res.status(400).json({ error: 'Enter a name and a valid email.' });
  if (!strongPassword(password)) return res.status(400).json({ error: 'Temporary password needs 10+ characters with a letter, a number and a symbol.' });
  if (await Admin.exists({ email })) return res.status(409).json({ error: 'That email is already an admin.' });
  const a = await Admin.create({ email, name, role, passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true });

  // Email them the login details. If email fails, the admin is still created
  // and the owner is told to share the password privately instead.
  let emailed = false;
  if (emailReady()) {
    try {
      const link = `${req.protocol}://${req.get('host')}/admin`;
      await sendMail({ to: email, ...newAdminEmail({ name, title, email, role, password, link, by: req.admin.name }) });
      emailed = true;
    } catch (err) {
      console.error('new admin email failed:', email, err.message);
    }
  }
  await audit(req, 'admin_created', 'admin', a._id, { email, role, emailed }); // never log the password
  res.status(201).json({ admin: a.toPublic(), emailed });
});
router.patch('/admins/:id', requireRole('owner'), async (req, res) => {
  const a = oid(req.params.id) && (await Admin.findById(req.params.id));
  if (!a) return res.status(404).json({ error: 'Admin not found' });
  if (String(a._id) === String(req.admin._id)) return res.status(400).json({ error: "You can't change your own role or disable yourself." });
  const changes = {};
  if (['owner', 'admin', 'moderator'].includes(req.body.role)) { a.role = req.body.role; changes.role = a.role; }
  if (typeof req.body.active === 'boolean') { a.active = req.body.active; changes.active = a.active; a.sessionVersion += 1; }
  // Code page access (owners always have it). Logged as its own action.
  if (typeof req.body.codeAccess === 'boolean' && req.body.codeAccess !== a.codeAccess) {
    a.codeAccess = req.body.codeAccess;
    await a.save();
    await audit(req, a.codeAccess ? 'code_access_granted' : 'code_access_revoked', 'admin', a._id, { email: a.email });
    if (!Object.keys(changes).length) return res.json({ admin: a.toPublic() });
  }
  await a.save();
  await audit(req, 'admin_updated', 'admin', a._id, { email: a.email, ...changes });
  res.json({ admin: a.toPublic() });
});
// Owner: remove an admin from the team for good.
// Their account, Face ID devices and meeting invites are deleted and they are
// logged out at once. Audit log entries keep their email, so history stays readable.
// (To block someone for a while instead, use Disable.)
router.delete('/admins/:id', requireRole('owner'), async (req, res) => {
  const a = oid(req.params.id) && (await Admin.findById(req.params.id));
  if (!a) return res.status(404).json({ error: 'Admin not found' });
  if (String(a._id) === String(req.admin._id)) return res.status(400).json({ error: "You can't remove yourself. Ask another owner." });
  // No last-owner check needed: the owner doing this always stays.
  const keys = await AdminPasskey.deleteMany({ admin: a._id });
  await Meeting.updateMany({ attendees: a._id }, { $pull: { attendees: a._id } });
  await Admin.deleteOne({ _id: a._id }); // their session token stops working on the next request
  await audit(req, 'admin_removed', 'admin', a._id, { email: a.email, name: a.name, role: a.role, faceIdRemoved: keys.deletedCount });
  res.json({ ok: true });
});
router.post('/admins/:id/logout', requireRole('owner'), async (req, res) => {
  const a = oid(req.params.id) && (await Admin.findById(req.params.id));
  if (!a) return res.status(404).json({ error: 'Admin not found' });
  a.sessionVersion += 1;
  await a.save();
  await audit(req, 'admin_force_logout', 'admin', a._id, { email: a.email });
  res.json({ ok: true });
});

// ---------- Bots (made by users on chatnet.co.in/bots) ----------
const Bot = require('../models/Bot');
router.get('/bots', async (req, res) => {
  const q = String(req.query.q || '').trim();
  let filter = {};
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const users = await User.find({ isBot: true, $or: [{ username: rx }, { name: rx }] }).select('_id').lean();
    filter = { user: { $in: users.map((u) => u._id) } };
  }
  const bots = await Bot.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  const people = await User.find({ _id: { $in: [...bots.map((b) => b.user), ...bots.map((b) => b.owner)] } }).select('name username').lean();
  const byId = new Map(people.map((p) => [String(p._id), p]));
  res.json({ bots: bots.map((b) => ({
    _id: String(b._id), mode: b.mode, disabled: b.disabled, disabledReason: b.disabledReason, createdAt: b.createdAt,
    stats: b.stats || {}, webhook: !!b.api?.webhookUrl, commands: (b.commands || []).length,
    bot: byId.get(String(b.user)), botUserId: String(b.user), owner: byId.get(String(b.owner)), ownerId: String(b.owner),
  })) });
});
// Switch a bot off / on (it stops answering and its token stops working)
router.patch('/bots/:id', requireRole('admin'), async (req, res) => {
  const b = await Bot.findById(req.params.id).catch(() => null);
  if (!b) return res.status(404).json({ error: 'Bot not found' });
  b.disabled = !!req.body.disabled;
  b.disabledReason = b.disabled ? String(req.body.reason || '').slice(0, 300) : undefined;
  await b.save();
  const u = await User.findById(b.user).select('username').lean();
  await audit(req, b.disabled ? 'bot_disabled' : 'bot_enabled', 'bot', b._id, { username: u?.username, reason: b.disabledReason });
  res.json({ ok: true });
});
router.delete('/bots/:id', requireRole('admin'), async (req, res) => {
  const b = await Bot.findById(req.params.id).catch(() => null);
  if (!b) return res.status(404).json({ error: 'Bot not found' });
  const u = await User.findById(b.user).select('username').lean();
  await User.updateOne({ _id: b.user }, { banned: true, bannedReason: 'Bot removed by Chat Net', name: 'Deleted bot', about: '' });
  await Bot.deleteOne({ _id: b._id });
  await audit(req, 'bot_deleted', 'bot', b._id, { username: u?.username });
  res.json({ ok: true });
});

module.exports = router;
