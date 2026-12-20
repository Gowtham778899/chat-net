const { passwordProblem } = require('../passwordRule');
const { notifyPasswordChanged } = require('../mailer');
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const mongoose = require('mongoose');
const User = require('../models/User');
const Photo = require('../models/Photo');
const { signToken } = require('../middleware/auth');

// My account: profile photo, privacy, blocked people, password, devices
const router = express.Router();
// Express 4 doesn't catch errors from async handlers, so send a 500 instead of crashing the server
for (const m of ['get', 'post', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('account:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}
const me = (req) => User.findById(req.userId);

// ---------- Overview for the Profile screens ----------
router.get('/', async (req, res) => {
  const user = await me(req);
  const blocked = await User.find({ _id: { $in: user.blocked || [] } });
  res.json({ user: user.toSelf(), blocked: blocked.map((u) => u.toPublic()) });
});

// ---------- Profile photo ----------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});

router.post('/photo', upload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a JPG, PNG or WebP image (max 2 MB).' });
  const user = await me(req);
  const key = crypto.randomBytes(16).toString('hex');
  await Photo.create({ key, owner: user._id, mime: req.file.mimetype, data: req.file.buffer });
  if (user.photoKey) await Photo.deleteOne({ key: user.photoKey });
  user.photoKey = key;
  user.avatarUrl = `/api/media/photo/${key}`;
  await user.save();
  res.json({ user: user.toSelf() });
});

router.delete('/photo', async (req, res) => {
  const user = await me(req);
  if (user.photoKey) await Photo.deleteOne({ key: user.photoKey });
  user.photoKey = undefined;
  user.avatarUrl = undefined;
  await user.save();
  res.json({ user: user.toSelf() });
});

// ---------- Privacy ----------
router.patch('/privacy', async (req, res) => {
  const user = await me(req);
  const before = !!user.privacy?.hideLastSeen;
  if (typeof req.body.hideLastSeen === 'boolean') user.privacy.hideLastSeen = req.body.hideLastSeen;
  if (typeof req.body.readReceipts === 'boolean') user.privacy.readReceipts = req.body.readReceipts;
  await user.save();
  const io = req.app.get('io');
  if (!before && user.privacy.hideLastSeen) io.emit('presence', { userId: String(user._id), online: false, lastSeen: null, hidden: true });
  if (before && !user.privacy.hideLastSeen) io.emit('presence', { userId: String(user._id), online: user.toCard().online, lastSeen: user.lastSeen });
  res.json({ user: user.toSelf() });
});

// ---------- Blocking ----------
router.post('/block/:id', async (req, res) => {
  const id = req.params.id;
  if (!mongoose.isValidObjectId(id) || id === req.userId || !(await User.exists({ _id: id }))) return res.status(400).json({ error: 'Unknown user' });
  const user = await User.findByIdAndUpdate(req.userId, { $addToSet: { blocked: id } }, { new: true });
  res.json({ user: user.toSelf() });
});

router.delete('/block/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Unknown user' });
  const user = await User.findByIdAndUpdate(req.userId, { $pull: { blocked: req.params.id } }, { new: true });
  res.json({ user: user.toSelf() });
});

// ---------- Password ----------
router.post('/password', async (req, res) => {
  const user = await me(req);
  const next = String(req.body.next || '');
  if (user.passwordHash && !(await bcrypt.compare(String(req.body.current || ''), user.passwordHash)))
    return res.status(400).json({ error: 'Your current password is wrong.' });
  const weak = passwordProblem(next, user);
  if (weak) return res.status(400).json({ error: weak.replace(/^Password/, 'New password') });
  user.passwordHash = await bcrypt.hash(next, 10);
  user.tokenVersion = (user.tokenVersion || 0) + 1; // log out other devices
  await user.save();
  kickOthers(req, user._id, req.body.socketId);
  notifyPasswordChanged(user, 'changed', req.ip); // "your password was changed" email
  res.json({ token: signToken(user._id, user.tokenVersion), user: user.toSelf() });
});

// ---------- Log out of every other device ----------
function kickOthers(req, userId, keepSocketId) {
  const io = req.app.get('io');
  io.in(String(userId)).fetchSockets().then((socks) => {
    for (const s of socks) {
      if (s.id === keepSocketId) continue;
      s.emit('account:logout', { reason: 'other-device' });
      setTimeout(() => s.disconnect(true), 300);
    }
  }).catch(() => {});
}

router.post('/logout-others', async (req, res) => {
  const user = await me(req);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  kickOthers(req, user._id, req.body.socketId);
  res.json({ token: signToken(user._id, user.tokenVersion), user: user.toSelf() });
});

module.exports = router;
