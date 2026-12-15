const express = require('express');
const User = require('../models/User');
const PremiumRequest = require('../models/PremiumRequest');
const { PLANS, LIMITS, THEMES, isPremium, usageOf, upgradeError } = require('../premium');
const Message = require('../models/Message');
const Group = require('../models/Group');
const { chatAccess, isViewOnce } = require('../chat');
const { chatReadable } = require('../chatlock');

const router = express.Router();
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (path, ...fns) => orig(path, ...fns.map((fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((err) => { console.error(err); res.status(500).json({ error: 'Something went wrong.' }); })));
}
const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const reqOut = (r) => r && { _id: String(r._id), plan: r.plan, status: r.status, reference: r.reference, note: r.note, reply: r.reply, createdAt: r.createdAt, decidedAt: r.decidedAt };

// My plan, limits, today's usage and my latest request
router.get('/', async (req, res) => {
  const user = await User.findById(req.userId);
  const last = await PremiumRequest.findOne({ user: req.userId }).sort({ createdAt: -1 }).lean();
  res.json({ plan: user.toSelf().plan, plans: PLANS, limits: LIMITS, usage: usageOf(user), themes: THEMES, request: reqOut(last) });
});

// Ask for Premium
router.post('/request', async (req, res) => {
  const plan = req.body.plan;
  if (!PLANS[plan]) return res.status(400).json({ error: 'Pick a plan.' });
  if (await PremiumRequest.exists({ user: req.userId, status: 'pending' })) return res.status(409).json({ error: 'You already have a request waiting. We’ll activate it soon.' });
  const r = await PremiumRequest.create({ user: req.userId, plan, reference: clean(req.body.reference, 80) || undefined, note: clean(req.body.note, 300) || undefined });
  const user = await User.findById(req.userId).select('name username avatarUrl avatarColor');
  req.app.get('io')?.of('/admin').to('admins').emit('premium:request', { _id: String(r._id), plan, user: user && { _id: String(user._id), name: user.name, username: user.username } });
  res.status(201).json({ request: reqOut(r) });
});

router.delete('/request', async (req, res) => {
  const r = await PremiumRequest.findOneAndUpdate({ user: req.userId, status: 'pending' }, { status: 'cancelled', decidedAt: new Date() }, { new: true });
  if (!r) return res.status(404).json({ error: 'No request waiting.' });
  res.json({ request: reqOut(r) });
});

// Premium glass themes
router.put('/theme', async (req, res) => {
  const theme = String(req.body.theme || 'default');
  if (!THEMES.includes(theme)) return res.status(400).json({ error: 'Unknown theme.' });
  const user = await User.findById(req.userId);
  if (theme !== 'default' && !isPremium(user)) return upgradeError(res, 'Themes are a Premium feature.', 'themes');
  user.theme = theme;
  await user.save();
  res.json({ user: user.toSelf() });
});

// Export a whole chat (the app turns it into a printable page → Save as PDF)
const LABEL = { image: '📷 Photo', gif: '🎞️ GIF', sticker: '✨ Sticker', audio: '🎤 Voice message', call: '📞 Call', poll: '📊 Poll', todo: '✅ List', expense: '💸 Expense', location: '📍 Live location', file: '📄 Document', studyset: '🧠 Quiz', room: '🎥 Study room' };
router.get('/export', async (req, res) => {
  const user = await User.findById(req.userId);
  if (!isPremium(user)) return upgradeError(res, 'Exporting chats is a Premium feature.', 'export');
  const t = await chatAccess(req.userId, { to: req.query.to, group: req.query.group });
  if (t.error) return res.status(403).json({ error: t.error });
  if (!(await chatReadable(req, res, t.group || t.to))) return;
  const me = String(req.userId);
  const filter = t.group ? { group: t.group } : { $or: [{ from: me, to: t.to }, { from: t.to, to: me }] };
  const msgs = await Message.find({ ...filter, hiddenFor: { $ne: me } }).sort({ createdAt: 1 }).limit(10000).lean();
  const ids = [...new Set(msgs.map((m) => String(m.from)).concat(t.to ? [t.to] : []))];
  const people = Object.fromEntries((await User.find({ _id: { $in: ids } }).select('name').lean()).map((u) => [String(u._id), u.name]));
  const title = t.group ? (await Group.findById(t.group).select('name').lean())?.name : people[t.to];
  res.json({
    title: title || 'Chat', exportedAt: new Date(), me, people, truncated: msgs.length === 10000,
    messages: msgs.map((m) => ({
      from: String(m.from), at: m.createdAt, type: m.type,
      text: m.deleted ? '🚫 This message was deleted' : m.removedByAdmin ? '🚫 Removed by an admin' : isViewOnce(m) ? '🕶️ View-once photo'
        : m.type === 'call' ? `📞 ${m.call?.kind || ''} call · ${m.call?.status || ''}${m.call?.duration ? ` · ${Math.round(m.call.duration / 60)} min` : ''}`
        : m.type === 'file' ? `📄 ${m.file?.name || 'Document'}${m.text ? ` — ${m.text}` : ''}`
        : m.type === 'text' || m.type === 'system' ? m.text : `${LABEL[m.type] || m.type}${m.text ? ` — ${m.text}` : ''}`,
      transcript: m.transcript?.text ? m.transcript.text.slice(0, 4000) : undefined,
      edited: !!m.editedAt, system: m.type === 'system',
    })),
  });
});

module.exports = router;
