const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { isOnline } = require('../presence');

const router = express.Router();

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Search people to start a new chat with
router.get('/search', async (req, res) => {
  const q = (req.query.q || '').trim();
  const filter = { _id: { $ne: req.userId }, $nor: [{ isBot: true, banned: true }] }; // hide deleted bots
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ username: rx }, { name: rx }];
  }
  const users = await User.find(filter).sort({ name: 1 }).limit(30);
  res.json({ users: users.map((u) => u.toCard()) });
});

// Update my profile
router.patch('/me', async (req, res) => {
  const update = {};
  if (typeof req.body.name === 'string' && req.body.name.trim())
    update.name = req.body.name.trim().slice(0, 40);
  if (typeof req.body.about === 'string') update.about = req.body.about.trim().slice(0, 140);
  const user = await User.findByIdAndUpdate(req.userId, update, { new: true });
  res.json({ user: user.toSelf() });
});

// Profile links and QR codes: chatnet.co.in/u/<username>
router.get('/by-username/:username', async (req, res) => {
  const username = String(req.params.username || '').toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) return res.status(404).json({ error: 'No one has that username.' });
  const user = await User.findOne({ username, $nor: [{ isBot: true, banned: true }] });
  if (!user) return res.status(404).json({ error: 'No one has that username.' });
  res.json({ user: user.toCard() });
});

router.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: 'Not found' });
  res.json({ user: user.toCard() });
});

module.exports = router;
