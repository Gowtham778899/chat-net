const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const Status = require('../models/Status');
const User = require('../models/User');
const Message = require('../models/Message');
const Group = require('../models/Group');
const Photo = require('../models/Photo');
const { blockedBetween } = require('../blocking');

const router = express.Router();
for (const m of ['get', 'post', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('status:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}

const DAY = 24 * 60 * 60 * 1000;
const MAX_ACTIVE = 30;
const BGS = ['#48426d', '#312c51', '#f1aa9b', '#f0c38e', '#2a9d8f', '#e76f51', '#6d597a', '#264653', '#b5179e', '#3a86ff'];
const live = () => ({ expiresAt: { $gt: new Date() } });

// People who can see my status: anyone I've chatted with, or who's in a group with me (not blocked)
async function contactsOf(me) {
  const meId = new mongoose.Types.ObjectId(String(me));
  const [sent, got, groups] = await Promise.all([
    Message.find({ from: meId, to: { $exists: true } }).distinct('to'),
    Message.find({ to: meId }).distinct('from'),
    Group.find({ members: meId }).select('members').lean(),
  ]);
  const set = new Set([...sent, ...got, ...groups.flatMap((g) => g.members)].map(String));
  set.delete(String(me));
  const out = [];
  for (const id of set) if (!(await blockedBetween(me, id))) out.push(id);
  return out;
}

async function canView(me, s) {
  if (String(s.user) === String(me)) return true;
  if (s.expiresAt < new Date()) return false;
  return (await contactsOf(s.user)).includes(String(me));
}

const shape = (s, me) => ({
  _id: String(s._id), type: s.type, text: s.text, bg: s.bg, imageUrl: s.imageUrl, createdAt: s.createdAt, expiresAt: s.expiresAt,
  seen: (s.viewers || []).some((v) => String(v.user) === String(me)),
});

// ---------- List: mine + my contacts' ----------
router.get('/', async (req, res) => {
  const me = String(req.userId);
  const contacts = await contactsOf(me);
  const [mine, theirs] = await Promise.all([
    Status.find({ user: me, ...live() }).sort({ createdAt: 1 }).lean(),
    Status.find({ user: { $in: contacts }, ...live() }).sort({ createdAt: 1 }).lean(),
  ]);
  const byUser = new Map();
  for (const s of theirs) {
    const k = String(s.user);
    if (!byUser.has(k)) byUser.set(k, []);
    byUser.get(k).push(shape(s, me));
  }
  const users = new Map((await User.find({ _id: { $in: [...byUser.keys()] } })).map((u) => [String(u._id), u.toPublic()]));
  const updates = [...byUser.entries()]
    .filter(([id]) => users.has(id))
    .map(([id, list]) => ({ user: users.get(id), statuses: list, allSeen: list.every((s) => s.seen), latest: list[list.length - 1].createdAt }))
    .sort((a, b) => (a.allSeen - b.allSeen) || (new Date(b.latest) - new Date(a.latest)));
  res.json({
    mine: mine.map((s) => ({ ...shape(s, me), views: (s.viewers || []).filter((v) => !v.hidden).length })),
    updates,
  });
});

// ---------- Post ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp|gif)$/.test(f.mimetype)) });
router.post('/', upload.single('photo'), async (req, res) => {
  const me = String(req.userId);
  const user = await User.findById(me).select('mutedUntil banned').lean();
  if (user?.mutedUntil && user.mutedUntil > new Date()) return res.status(403).json({ error: 'You can’t post right now.' });
  if ((await Status.countDocuments({ user: me, ...live() })) >= MAX_ACTIVE) return res.status(400).json({ error: `You can have up to ${MAX_ACTIVE} statuses at a time.` });
  const text = String(req.body.text || '').trim().slice(0, 700);
  const expiresAt = new Date(Date.now() + DAY);
  let s;
  if (req.file) {
    const key = crypto.randomBytes(16).toString('hex');
    await Photo.create({ key, owner: me, mime: req.file.mimetype, data: req.file.buffer, expiresAt: new Date(expiresAt.getTime() + 60000) });
    s = await Status.create({ user: me, type: 'image', text, imageUrl: `/api/media/photo/${key}`, photoKey: key, expiresAt });
  } else {
    if (!text) return res.status(400).json({ error: 'Type something or pick a photo.' });
    s = await Status.create({ user: me, type: 'text', text, bg: BGS.includes(req.body.bg) ? req.body.bg : BGS[0], expiresAt });
  }
  const io = req.app.get('io');
  const contacts = await contactsOf(me);
  contacts.forEach((c) => io.to(c).emit('status:new', { userId: me }));
  io.to(me).emit('status:new', { userId: me });
  res.status(201).json({ status: { ...shape(s, me), views: 0 } });
});

// ---------- Seen ----------
router.post('/:id/view', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const s = await Status.findById(req.params.id);
  const me = String(req.userId);
  if (!s || !(await canView(me, s))) return res.status(404).json({ error: 'Not found' });
  if (String(s.user) !== me && !(s.viewers || []).some((v) => String(v.user) === me)) {
    const reader = await User.findById(me).select('privacy').lean();
    const hidden = reader?.privacy?.readReceipts === false; // no read receipts → not shown in "Viewed by"
    s.viewers.push({ user: me, at: new Date(), hidden });
    await s.save();
    if (!hidden) req.app.get('io').to(String(s.user)).emit('status:viewed', { statusId: String(s._id), views: s.viewers.filter((v) => !v.hidden).length });
  }
  res.json({ ok: true });
});

router.get('/:id/viewers', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const s = await Status.findById(req.params.id).lean();
  if (!s || String(s.user) !== String(req.userId)) return res.status(404).json({ error: 'Not found' });
  const vis = (s.viewers || []).filter((v) => !v.hidden);
  const users = new Map((await User.find({ _id: { $in: vis.map((v) => v.user) } })).map((u) => [String(u._id), u.toPublic()]));
  res.json({ viewers: vis.filter((v) => users.has(String(v.user))).map((v) => ({ user: users.get(String(v.user)), at: v.at })).sort((a, b) => new Date(b.at) - new Date(a.at)) });
});

router.delete('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const s = await Status.findOne({ _id: req.params.id, user: req.userId });
  if (!s) return res.status(404).json({ error: 'Not found' });
  if (s.photoKey) await Photo.deleteOne({ key: s.photoKey });
  await Status.deleteOne({ _id: s._id });
  res.json({ ok: true });
});

module.exports = router;
