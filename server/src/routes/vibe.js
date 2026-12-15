const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { DEFAULT_REPLY } = require('../focus');

// Mood / vibe and Focus mode
const router = express.Router();
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('vibe:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const isEmoji = (s) => s && [...s].length <= 4 && !/[\w<>]/.test(s);

// ---------- Mood ----------
router.put('/mood', async (req, res) => {
  const emoji = clean(req.body.emoji, 12);
  const text = clean(req.body.text, 30);
  const song = clean(req.body.song, 60);
  if (emoji && !isEmoji(emoji)) return res.status(400).json({ error: 'Pick one emoji for your mood.' });
  if (!emoji && !text && !song) return res.status(400).json({ error: 'Choose a mood, write one, or add a song.' });
  const hours = [1, 4, 24].includes(Number(req.body.hours)) ? Number(req.body.hours) : 0; // 0 = until I change it
  const now = new Date();
  const user = await User.findByIdAndUpdate(req.userId, {
    mood: { emoji, text, song, setAt: now, expiresAt: hours ? new Date(now.getTime() + hours * 3600000) : undefined },
  }, { new: true });
  req.app.get('io').emit('user:mood', { userId: String(user._id), mood: user.toPublic().mood || null });
  res.json({ user: user.toSelf() });
});

router.delete('/mood', async (req, res) => {
  const user = await User.findByIdAndUpdate(req.userId, { $unset: { mood: 1 } }, { new: true });
  req.app.get('io').emit('user:mood', { userId: String(user._id), mood: null });
  res.json({ user: user.toSelf() });
});

// ---------- Focus mode ----------
router.put('/focus', async (req, res) => {
  const minutes = Math.round(Number(req.body.minutes));
  if (!(minutes >= 15 && minutes <= 12 * 60)) return res.status(400).json({ error: 'Pick a time between 15 minutes and 12 hours.' });
  const allowed = [...new Set((Array.isArray(req.body.allowed) ? req.body.allowed : []).map(String))]
    .filter((id) => mongoose.isValidObjectId(id) && id !== req.userId).slice(0, 100);
  const reply = clean(req.body.reply, 140) || DEFAULT_REPLY;
  const until = new Date(Date.now() + minutes * 60000);
  const user = await User.findByIdAndUpdate(req.userId, { focus: { until, allowed, reply, replied: [] } }, { new: true });
  req.app.get('io').emit('user:focus', { userId: String(user._id), focusUntil: until });
  res.json({ user: user.toSelf() });
});

router.delete('/focus', async (req, res) => {
  const user = await User.findByIdAndUpdate(req.userId, { $unset: { focus: 1 } }, { new: true });
  req.app.get('io').emit('user:focus', { userId: String(user._id), focusUntil: null });
  res.json({ user: user.toSelf() });
});

module.exports = router;
