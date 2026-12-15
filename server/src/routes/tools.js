const express = require('express');
const mongoose = require('mongoose');
const Message = require('../models/Message');
const User = require('../models/User');
const { resolveTarget, chatAccess, forUser, groupRoom, emitTo, canSee, sid } = require('../chat');
const { isConnected } = require('../presence');
const { scanMessage } = require('../admin/moderation');
const { maybeAutoReply } = require('../focus');
const { patchFor, endLocation } = require('../liveLocation');
const { notMuted } = require('./messages');

// Chat tools: polls, to-do lists, expense splitting and live location.
// They work in groups and in 1-to-1 chats.
const router = express.Router();
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('tools:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const rupees = (paise) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

// Check the target and save + send a new tool message
async function target(req, res) {
  const t = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
  if (t.error) { res.status(t.blocked ? 403 : 400).json({ error: t.error }); return null; }
  return t;
}
async function post(req, res, t, fields) {
  const message = await Message.create({
    from: req.userId, ...(t.group ? { group: t.group } : { to: t.to }),
    status: t.group || isConnected(t.to) ? 'delivered' : 'sent', ...fields,
  });
  const io = req.app.get('io');
  const out = forUser(message, req.userId);
  if (t.group) io.to(groupRoom(t.group)).emit('message:new', out);
  else io.to(t.to).to(String(req.userId)).emit('message:new', out);
  scanMessage(io, Object.assign(message.toObject(), { type: 'text' }));
  if (!t.group) maybeAutoReply(io, message);
  res.status(201).json({ message: out });
}

// Load a tool message I'm allowed to use
async function toolMessage(req, res, type) {
  const m = mongoose.isValidObjectId(req.params.id) ? await Message.findById(req.params.id) : null;
  if (!m || m.type !== type || m.deleted || m.removedByAdmin || !(await canSee(req.userId, m))) {
    res.status(404).json({ error: 'This message is no longer available.' });
    return null;
  }
  return m;
}
const patch = (req, m, fields) => emitTo(req.app.get('io'), m, 'message:patch', { _id: sid(m._id), from: sid(m.from), to: sid(m.to), group: sid(m.group), ...fields });

// ---------- Polls ----------
const pollOf = (m) => ({ question: m.poll.question, multi: !!m.poll.multi, options: m.poll.options.map((o) => ({ text: o.text, votes: (o.votes || []).map(String) })) });

router.post('/poll', notMuted, async (req, res) => {
  const t = await target(req, res);
  if (!t) return;
  const question = clean(req.body.question, 200);
  const seen = new Set();
  const options = (Array.isArray(req.body.options) ? req.body.options : []).map((o) => clean(o, 80)).filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()));
  if (!question) return res.status(400).json({ error: 'Write the question first.' });
  if (options.length < 2) return res.status(400).json({ error: 'Add at least 2 different options.' });
  if (options.length > 8) return res.status(400).json({ error: 'A poll can have up to 8 options.' });
  await post(req, res, t, {
    type: 'poll', text: `📊 ${question}\n${options.map((o) => `• ${o}`).join('\n')}`,
    poll: { question, multi: !!req.body.multi, options: options.map((text) => ({ text, votes: [] })) },
  });
});

router.post('/poll/:id/vote', async (req, res) => {
  const m = await toolMessage(req, res, 'poll');
  if (!m) return;
  const idx = Number(req.body.option);
  const opts = m.poll.options;
  if (!Number.isInteger(idx) || idx < 0 || idx >= opts.length) return res.status(400).json({ error: 'Pick one of the options.' });
  const me = String(req.userId);
  const had = opts[idx].votes.map(String).includes(me);
  if (m.poll.multi) opts[idx].votes = had ? opts[idx].votes.filter((v) => String(v) !== me) : [...opts[idx].votes, req.userId];
  else {
    opts.forEach((o) => { o.votes = o.votes.filter((v) => String(v) !== me); });
    if (!had) opts[idx].votes.push(req.userId);
  }
  m.markModified('poll');
  await m.save();
  patch(req, m, { poll: pollOf(m) });
  res.json({ poll: pollOf(m) });
});

// ---------- To-do lists ----------
const todoOf = (m) => ({ title: m.todo.title, items: m.todo.items.map((i) => ({ text: i.text, done: !!i.done, by: i.by && String(i.by) })) });

router.post('/todo', notMuted, async (req, res) => {
  const t = await target(req, res);
  if (!t) return;
  const title = clean(req.body.title, 80);
  const items = (Array.isArray(req.body.items) ? req.body.items : []).map((x) => clean(x, 120)).filter(Boolean).slice(0, 30);
  if (!title) return res.status(400).json({ error: 'Give the list a title.' });
  if (!items.length) return res.status(400).json({ error: 'Add at least one item.' });
  await post(req, res, t, { type: 'todo', text: `✅ ${title}\n${items.map((i) => `• ${i}`).join('\n')}`, todo: { title, items: items.map((text) => ({ text, done: false })) } });
});

router.post('/todo/:id/toggle', async (req, res) => {
  const m = await toolMessage(req, res, 'todo');
  if (!m) return;
  const i = Number(req.body.index);
  if (!Number.isInteger(i) || i < 0 || i >= m.todo.items.length) return res.status(400).json({ error: 'No such item.' });
  const item = m.todo.items[i];
  item.done = !item.done;
  item.by = item.done ? req.userId : undefined;
  m.markModified('todo');
  await m.save();
  patch(req, m, { todo: todoOf(m) });
  res.json({ todo: todoOf(m) });
});

router.post('/todo/:id/add', async (req, res) => {
  const m = await toolMessage(req, res, 'todo');
  if (!m) return;
  const text = clean(req.body.text, 120);
  if (!text) return res.status(400).json({ error: 'Write the item first.' });
  if (m.todo.items.length >= 50) return res.status(400).json({ error: 'A list can have up to 50 items.' });
  m.todo.items.push({ text, done: false });
  m.markModified('todo');
  await m.save();
  patch(req, m, { todo: todoOf(m) });
  res.json({ todo: todoOf(m) });
});

// ---------- Expenses ----------
const expenseOf = (m) => ({ title: m.expense.title, amount: m.expense.amount, paidBy: String(m.expense.paidBy), shares: m.expense.shares.map((s) => ({ user: String(s.user), amount: s.amount, paid: !!s.paid })) });

router.post('/expense', notMuted, async (req, res) => {
  const t = await target(req, res);
  if (!t) return;
  const members = (t.group ? t.groupDoc.members : [req.userId, t.to]).map(String);
  const title = clean(req.body.title, 80);
  const paise = Math.round(Number(req.body.amount) * 100);
  if (!title) return res.status(400).json({ error: 'What was the expense for?' });
  if (!(paise >= 100 && paise <= 1e9)) return res.status(400).json({ error: 'Enter an amount between ₹1 and ₹1,00,00,000.' });
  const paidBy = String(req.body.paidBy || req.userId);
  if (!members.includes(paidBy)) return res.status(400).json({ error: 'The person who paid must be in this chat.' });
  const split = [...new Set((Array.isArray(req.body.split) && req.body.split.length ? req.body.split : members).map(String))];
  if (!split.length || split.some((id) => !members.includes(id))) return res.status(400).json({ error: 'Pick who shares this expense (people in this chat).' });
  const base = Math.floor(paise / split.length);
  let extra = paise - base * split.length;
  const shares = split.map((user) => ({ user, amount: base + (extra-- > 0 ? 1 : 0), paid: user === paidBy }));
  const payer = await User.findById(paidBy).select('name').lean();
  await post(req, res, t, {
    type: 'expense',
    text: `💸 ${title}: ₹${rupees(paise)} paid by ${payer?.name?.split(' ')[0] || 'someone'}, split ${split.length} way${split.length > 1 ? 's' : ''}`,
    expense: { title, amount: paise, paidBy, shares },
  });
});

// The person who paid marks (or un-marks) that someone paid them back
router.post('/expense/:id/settle', async (req, res) => {
  const m = await toolMessage(req, res, 'expense');
  if (!m) return;
  if (String(m.expense.paidBy) !== String(req.userId)) return res.status(403).json({ error: 'Only the person who paid can mark this.' });
  const share = m.expense.shares.find((s) => String(s.user) === String(req.body.user));
  if (!share || String(share.user) === String(m.expense.paidBy)) return res.status(400).json({ error: 'No such share.' });
  share.paid = !share.paid;
  m.markModified('expense');
  await m.save();
  patch(req, m, { expense: expenseOf(m) });
  res.json({ expense: expenseOf(m) });
});

// Who owes whom in this chat (only unpaid shares count), as the fewest payments
router.get('/balances', async (req, res) => {
  const t = await chatAccess(req.userId, { to: req.query.to, group: req.query.group });
  if (t.error) return res.status(404).json({ error: t.error });
  const filter = t.group ? { group: t.group } : { $or: [{ from: req.userId, to: t.to }, { from: t.to, to: req.userId }] };
  const msgs = await Message.find({ ...filter, type: 'expense', deleted: { $ne: true }, removedByAdmin: { $ne: true } }).lean();
  const net = new Map();
  const add = (u, v) => net.set(u, (net.get(u) || 0) + v);
  for (const m of msgs) {
    for (const s of m.expense?.shares || []) {
      if (s.paid) continue;
      add(String(m.expense.paidBy), s.amount);
      add(String(s.user), -s.amount);
    }
  }
  const cred = [...net].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([u, v]) => [u, v]);
  const debt = [...net].filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).map(([u, v]) => [u, -v]);
  const transfers = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const amt = Math.min(debt[i][1], cred[j][1]);
    transfers.push({ from: debt[i][0], to: cred[j][0], amount: amt });
    debt[i][1] -= amt; cred[j][1] -= amt;
    if (!debt[i][1]) i++;
    if (!cred[j][1]) j++;
  }
  res.json({ transfers, net: Object.fromEntries(net) });
});

// ---------- Live location ----------
const MINUTES = [15, 60, 480];
router.post('/location', notMuted, async (req, res) => {
  const t = await target(req, res);
  if (!t) return;
  const minutes = Number(req.body.minutes);
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  if (!MINUTES.includes(minutes)) return res.status(400).json({ error: 'Pick 15 minutes, 1 hour or 8 hours.' });
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || req.body.lat === '' || req.body.lng === '' || req.body.lat == null) return res.status(400).json({ error: 'Couldn’t read your location.' });
  if ((await Message.countDocuments({ from: req.userId, type: 'location', 'location.ended': false })) >= 3)
    return res.status(400).json({ error: 'You can share your location in up to 3 chats at once. Stop one first.' });
  const now = new Date();
  await post(req, res, t, {
    type: 'location', text: '📍 Live location',
    location: { lat, lng, accuracy: Math.min(Number(req.body.accuracy) || 0, 100000), startedAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + minutes * 60000), ended: false },
  });
});

// My live shares that are still running (the app resumes them after a reload)
router.get('/location/active', async (req, res) => {
  const msgs = await Message.find({ from: req.userId, type: 'location', 'location.ended': false, 'location.expiresAt': { $gt: new Date() } }).lean();
  res.json({ shares: msgs.map((m) => ({ _id: String(m._id), expiresAt: m.location.expiresAt })) });
});

router.post('/location/:id/stop', async (req, res) => {
  const m = await toolMessage(req, res, 'location');
  if (!m || String(m.from) !== String(req.userId)) return m && res.status(403).json({ error: 'Only you can stop your location.' });
  await endLocation(req.app.get('io'), m);
  res.json({ ok: true, location: patchFor(m).location });
});

module.exports = router;
