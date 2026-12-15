const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const { signUnlock, validUnlock, UNLOCK_MINUTES } = require('../chatlock');

// Secret chats: set a PIN, lock / unlock chats, get a short unlock token
const router = express.Router();
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('secret:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}

const PIN_RE = /^\d{4,6}$/;
const MAX_FAILS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;

// Checks a PIN with a limit on wrong guesses. Returns { ok } or { error, status }
async function checkPin(userId, pin) {
  const u = await User.findById(userId).select('chatLock');
  if (!u?.chatLock?.pinHash) return { error: 'Set a secret-chat PIN first.', status: 400 };
  if (u.chatLock.lockedUntil && u.chatLock.lockedUntil > new Date()) {
    const mins = Math.ceil((u.chatLock.lockedUntil - Date.now()) / 60000);
    return { error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, status: 429 };
  }
  if (await bcrypt.compare(String(pin || ''), u.chatLock.pinHash)) {
    if (u.chatLock.fails) await User.updateOne({ _id: userId }, { 'chatLock.fails': 0, $unset: { 'chatLock.lockedUntil': 1 } });
    return { ok: true, user: u };
  }
  const fails = (u.chatLock.fails || 0) + 1;
  if (fails >= MAX_FAILS) {
    await User.updateOne({ _id: userId }, { 'chatLock.fails': 0, 'chatLock.lockedUntil': new Date(Date.now() + LOCKOUT_MS) });
    return { error: `Too many wrong PINs. Locked for ${LOCKOUT_MS / 60000} minutes.`, status: 429 };
  }
  await User.updateOne({ _id: userId }, { 'chatLock.fails': fails });
  return { error: `Wrong PIN. ${MAX_FAILS - fails} ${MAX_FAILS - fails === 1 ? 'try' : 'tries'} left.`, status: 400 };
}

// Create or change the PIN
router.post('/pin', async (req, res) => {
  const pin = String(req.body.pin || '');
  if (!PIN_RE.test(pin)) return res.status(400).json({ error: 'The PIN must be 4 to 6 numbers.' });
  const u = await User.findById(req.userId).select('chatLock');
  if (u.chatLock?.pinHash) {
    const r = await checkPin(req.userId, req.body.current);
    if (!r.ok) return res.status(r.status).json({ error: r.error });
  }
  const pinHash = await bcrypt.hash(pin, 10);
  const user = await User.findByIdAndUpdate(req.userId, { 'chatLock.pinHash': pinHash, 'chatLock.fails': 0, $unset: { 'chatLock.lockedUntil': 1 } }, { new: true });
  res.json({ user: user.toSelf(), token: signUnlock(req.userId) });
});

// Turn the feature off (also unlocks every chat)
router.delete('/pin', async (req, res) => {
  const r = await checkPin(req.userId, req.body.pin);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  const user = await User.findByIdAndUpdate(req.userId, { $unset: { chatLock: 1 } }, { new: true });
  res.json({ user: user.toSelf() });
});

// Enter the PIN → a token that opens locked chats for a few minutes
router.post('/unlock', async (req, res) => {
  const r = await checkPin(req.userId, req.body.pin);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.json({ token: signUnlock(req.userId), minutes: UNLOCK_MINUTES });
});

// Lock a chat (a person or a group)
router.post('/lock/:chatId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.chatId)) return res.status(400).json({ error: 'Unknown chat' });
  const u = await User.findById(req.userId).select('chatLock');
  if (!u.chatLock?.pinHash) return res.status(400).json({ error: 'Set a secret-chat PIN first.' });
  const user = await User.findByIdAndUpdate(req.userId, { $addToSet: { 'chatLock.chats': req.params.chatId } }, { new: true });
  res.json({ user: user.toSelf() });
});

// Remove the lock from a chat (needs the PIN or a valid unlock token)
router.delete('/lock/:chatId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.chatId)) return res.status(400).json({ error: 'Unknown chat' });
  if (!validUnlock(req.headers['x-chatlock'], req.userId)) {
    const r = await checkPin(req.userId, req.body.pin);
    if (!r.ok) return res.status(r.status).json({ error: r.error });
  }
  const user = await User.findByIdAndUpdate(req.userId, { $pull: { 'chatLock.chats': req.params.chatId } }, { new: true });
  res.json({ user: user.toSelf() });
});

module.exports = router;
