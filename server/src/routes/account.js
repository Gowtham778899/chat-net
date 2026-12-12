const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const mongoose = require('mongoose');
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} = require('@simplewebauthn/server');
const User = require('../models/User');
const Photo = require('../models/Photo');
const Passkey = require('../models/Passkey');
const { signToken } = require('../middleware/auth');
const { rpFor, deviceNameFrom } = require('../webauthn');

// My account: profile photo, privacy, blocked people, password, devices, Face ID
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
  const [blocked, passkeys] = await Promise.all([
    User.find({ _id: { $in: user.blocked || [] } }),
    Passkey.find({ user: req.userId }).sort({ createdAt: -1 }).lean(),
  ]);
  res.json({
    user: user.toSelf(),
    blocked: blocked.map((u) => u.toPublic()),
    passkeys: passkeys.map((p) => ({ _id: p._id, deviceName: p.deviceName, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt, backedUp: p.backedUp })),
  });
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
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  user.passwordHash = await bcrypt.hash(next, 10);
  user.tokenVersion = (user.tokenVersion || 0) + 1; // log out other devices
  await user.save();
  kickOthers(req, user._id, req.body.socketId);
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

// ---------- Face ID / passkeys ----------
const pending = new Map(); // userId -> { challenge, expires }

router.post('/passkeys/options', async (req, res) => {
  const user = await me(req);
  const existing = await Passkey.find({ user: user._id }).lean();
  if (existing.length >= 10) return res.status(400).json({ error: 'You can add up to 10 devices. Remove one first.' });
  const { rpID } = rpFor(req);
  const options = await generateRegistrationOptions({
    rpName: 'Chat Net',
    rpID,
    userID: new TextEncoder().encode(String(user._id)),
    userName: user.username,
    userDisplayName: user.name,
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  pending.set(String(user._id), { challenge: options.challenge, expires: Date.now() + 5 * 60 * 1000 });
  res.json({ options });
});

router.post('/passkeys/verify', async (req, res) => {
  const p = pending.get(req.userId);
  pending.delete(req.userId);
  if (!p || p.expires < Date.now()) return res.status(400).json({ error: 'That took too long. Please try again.' });
  const { rpID, origin } = rpFor(req);
  let v;
  try {
    v = await verifyRegistrationResponse({ response: req.body.response, expectedChallenge: p.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  } catch (err) {
    console.error('passkey register:', err.message);
    return res.status(400).json({ error: 'Could not set up Face ID on this device.' });
  }
  if (!v.verified) return res.status(400).json({ error: 'Could not set up Face ID on this device.' });
  const c = v.registrationInfo.credential;
  if (await Passkey.exists({ credentialId: c.id })) return res.status(409).json({ error: 'This device is already added.' });
  const pk = await Passkey.create({
    user: req.userId,
    credentialId: c.id,
    publicKey: Buffer.from(c.publicKey).toString('base64url'),
    counter: c.counter,
    transports: c.transports || req.body.response?.response?.transports || [],
    deviceName: String(req.body.deviceName || '').trim().slice(0, 60) || deviceNameFrom(req.headers['user-agent']),
    backedUp: v.registrationInfo.credentialBackedUp,
  });
  res.status(201).json({ passkey: { _id: pk._id, deviceName: pk.deviceName, createdAt: pk.createdAt } });
});

router.delete('/passkeys/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const r = await Passkey.deleteOne({ _id: req.params.id, user: req.userId });
  if (!r.deletedCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

module.exports = router;
