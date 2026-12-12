const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const Message = require('../models/Message');
const User = require('../models/User');
const VoiceNote = require('../models/VoiceNote');
const { blockedBetween } = require('../blocking');
const { isOnline, isConnected } = require('../presence');

const router = express.Router();

// Muted users (spam or admin action) can't send anything
async function notMuted(req, res, next) {
  const me = await User.findById(req.userId).select('mutedUntil').lean();
  if (me?.mutedUntil && me.mutedUntil > new Date()) {
    const mins = Math.ceil((me.mutedUntil - Date.now()) / 60000);
    return res.status(403).json({ error: `You can't send messages for ${mins} more minute${mins === 1 ? '' : 's'}.`, muted: true });
  }
  next();
}


const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 6) || '.jpg';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});

// If the reader turned off blue ticks, the sender only ever sees "delivered"
function hideReceipt(m, me) {
  if (m && m.readHidden && String(m.from) === String(me) && m.status === 'read') return { ...m, status: 'delivered' };
  return m;
}


// Chat list: one row per person I've talked to, with last message and unread count
router.get('/conversations', async (req, res) => {
  const me = new mongoose.Types.ObjectId(req.userId);
  const rows = await Message.aggregate([
    { $match: { $or: [{ from: me }, { to: me }] } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: { $cond: [{ $eq: ['$from', me] }, '$to', '$from'] },
        lastMessage: { $first: '$$ROOT' },
        unread: {
          $sum: {
            $cond: [{ $and: [{ $eq: ['$to', me] }, { $ne: ['$status', 'read'] }] }, 1, 0],
          },
        },
      },
    },
    { $sort: { 'lastMessage.createdAt': -1 } },
  ]);

  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } });
  const byId = new Map(users.map((u) => [u._id.toString(), u]));

  res.json({
    conversations: rows
      .filter((r) => byId.has(r._id.toString()))
      .map((r) => ({
        user: byId.get(r._id.toString()).toCard(),
        lastMessage: hideReceipt(r.lastMessage, req.userId),
        unread: r.unread,
      })),
  });
});

// Call history: my latest voice/video calls, with the other person
router.get('/calls', async (req, res) => {
  const me = String(req.userId);
  const calls = await Message.find({ type: 'call', $or: [{ from: req.userId }, { to: req.userId }] })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  const ids = [...new Set(calls.map((c) => (String(c.from) === me ? String(c.to) : String(c.from))))];
  const users = await User.find({ _id: { $in: ids } });
  const byId = new Map(users.map((u) => [u._id.toString(), u.toCard()]));
  res.json({
    calls: calls
      .map((c) => ({ ...c, user: byId.get(String(c.from) === me ? String(c.to) : String(c.from)) }))
      .filter((c) => c.user),
  });
});

// Messages between me and another user (latest 300)
router.get('/with/:userId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId))
    return res.status(404).json({ error: 'Not found' });
  const other = req.params.userId;
  const messages = await Message.find({
    $or: [
      { from: req.userId, to: other },
      { from: other, to: req.userId },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(300);
  res.json({ messages: messages.reverse().map((m) => hideReceipt(m.toObject ? m.toObject() : m, req.userId)) });
});

// Send a photo
router.post('/image', notMuted, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose an image file (max 10 MB)' });
  const to = req.body.to;
  if (!mongoose.isValidObjectId(to) || !(await User.exists({ _id: to })))
    return res.status(400).json({ error: 'Unknown recipient' });
  const blockErr = await blockedBetween(req.userId, to);
  if (blockErr) return res.status(403).json({ error: blockErr });

  const message = await Message.create({
    from: req.userId,
    to,
    type: 'image',
    imageUrl: `/uploads/${req.file.filename}`,
    text: (req.body.caption || '').slice(0, 1000),
    status: isConnected(to) ? 'delivered' : 'sent',
  });

  const io = req.app.get('io');
  io.to(to).to(req.userId).emit('message:new', message);
  res.status(201).json({ message });
});

// Send a voice message (recorded in the browser)
const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 }, // ~5+ minutes of voice
  fileFilter: (req, file, cb) => cb(null, /^(audio|video)\/(webm|ogg|mp4|mpeg|aac|x-m4a|m4a|wav)/.test(file.mimetype)),
});

router.post('/voice', notMuted, voiceUpload.single('audio'), async (req, res) => {
  if (!req.file || !req.file.size) return res.status(400).json({ error: 'No recording received' });
  const to = req.body.to;
  if (!mongoose.isValidObjectId(to) || !(await User.exists({ _id: to })))
    return res.status(400).json({ error: 'Unknown recipient' });
  const blockErr = await blockedBetween(req.userId, to);
  if (blockErr) return res.status(403).json({ error: blockErr });

  const key = crypto.randomBytes(18).toString('hex');
  await VoiceNote.create({ key, owner: req.userId, mime: req.file.mimetype.replace(/^video\//, 'audio/'), data: req.file.buffer });
  const duration = Math.max(1, Math.min(600, Math.round(Number(req.body.duration) || 1)));

  const message = await Message.create({
    from: req.userId,
    to,
    type: 'audio',
    audioUrl: `/api/media/voice/${key}`,
    media: { duration },
    status: isConnected(to) ? 'delivered' : 'sent',
  });

  const io = req.app.get('io');
  io.to(to).to(req.userId).emit('message:new', message);
  res.status(201).json({ message });
});

module.exports = router;
