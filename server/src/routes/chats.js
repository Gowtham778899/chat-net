// Per-chat settings.
//  - Mine only (ChatPref): pin, mute, archive, wallpaper
//  - Shared with the chat (ChatSetting): disappearing messages timer
const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const ChatPref = require('../models/ChatPref');
const Group = require('../models/Group');
const User = require('../models/User');
const Photo = require('../models/Photo');
const Message = require('../models/Message');
const { resolveTarget, forUser, groupRoom } = require('../chat');
const { TIMERS, keyFor, secondsFor, setSeconds, label } = require('../disappear');

const router = express.Router();
const MAX_PINNED = 3;
const ALWAYS = new Date('9999-12-31T00:00:00Z');
const WALLPAPER = /^(none|[a-z0-9-]{2,24}|photo:[a-f0-9]{32})$/;

const prefOut = (p) => (p ? {
  pinnedAt: p.pinnedAt || null,
  mutedUntil: p.mutedUntil && p.mutedUntil > new Date() ? p.mutedUntil : null,
  archived: !!p.archived,
  wallpaper: p.wallpaper || null,
} : { pinnedAt: null, mutedUntil: null, archived: false, wallpaper: null });

// Is this a chat I'm part of? (a person I can talk to, or a group I'm in)
async function myChat(me, chat) {
  if (!mongoose.isValidObjectId(chat) || String(chat) === String(me)) return null;
  const g = await Group.findById(chat).select('members admins name').lean();
  if (g) return g.members.map(String).includes(String(me)) ? { group: g } : null;
  return (await User.exists({ _id: chat })) ? { user: chat } : null;
}

// ---------- Mine: pin / mute / archive / wallpaper ----------
router.get('/prefs', async (req, res) => {
  const list = await ChatPref.find({ user: req.userId }).lean();
  const prefs = {};
  for (const p of list) prefs[p.chat] = prefOut(p);
  res.json({ prefs });
});

router.patch('/prefs/:chat', async (req, res) => {
  const chat = String(req.params.chat);
  const isDefault = chat === 'default';
  if (!isDefault && !(await myChat(req.userId, chat))) return res.status(404).json({ error: 'Chat not found' });
  const set = {};
  const unset = {};
  const b = req.body || {};
  if (!isDefault && typeof b.pinned === 'boolean') {
    if (b.pinned) {
      const pinned = await ChatPref.countDocuments({ user: req.userId, chat: { $ne: chat }, pinnedAt: { $ne: null } });
      if (pinned >= MAX_PINNED) return res.status(409).json({ error: `You can pin up to ${MAX_PINNED} chats. Unpin one first.` });
      set.pinnedAt = new Date();
    } else unset.pinnedAt = 1;
  }
  if (!isDefault && b.mute !== undefined) {
    const until = { '8h': new Date(Date.now() + 8 * 3600e3), '1w': new Date(Date.now() + 7 * 864e5), always: ALWAYS }[b.mute];
    if (b.mute === 'off' || b.mute === null) unset.mutedUntil = 1;
    else if (until) set.mutedUntil = until;
    else return res.status(400).json({ error: 'Pick 8 hours, 1 week or always' });
  }
  if (!isDefault && typeof b.archived === 'boolean') {
    set.archived = b.archived;
    if (b.archived) unset.pinnedAt = 1; // archived chats leave the pinned spots
  }
  if (b.wallpaper !== undefined) {
    if (b.wallpaper === null || b.wallpaper === '') unset.wallpaper = 1;
    else if (!WALLPAPER.test(String(b.wallpaper))) return res.status(400).json({ error: 'Unknown wallpaper' });
    else {
      const w = String(b.wallpaper);
      if (w.startsWith('photo:') && !(await Photo.exists({ key: w.slice(6), owner: req.userId, kind: 'wallpaper' }))) return res.status(400).json({ error: 'Upload the photo first' });
      set.wallpaper = w;
    }
  }
  const p = await ChatPref.findOneAndUpdate(
    { user: req.userId, chat },
    { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) },
    { upsert: true, new: true }
  );
  // "Use for all chats": clear per-chat wallpapers so the default shows everywhere
  if (isDefault && b.applyToAll) await ChatPref.updateMany({ user: req.userId, chat: { $ne: 'default' } }, { $unset: { wallpaper: 1 } });
  cleanWallpaperPhotos(req.userId).catch(() => {});
  res.json({ chat, pref: prefOut(p) });
});

// Own photo as a wallpaper (the app shrinks it first)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 }, fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(f.mimetype)) });
router.post('/wallpaper', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG or WebP photo (max 4 MB).' });
  const key = crypto.randomBytes(16).toString('hex');
  await Photo.create({ key, owner: req.userId, mime: req.file.mimetype, data: req.file.buffer, kind: 'wallpaper' });
  res.status(201).json({ wallpaper: `photo:${key}`, url: `/api/media/photo/${key}` });
});

// Delete my wallpaper photos that no chat uses any more (keep ones uploaded in the last hour,
// in case the picker is still open)
async function cleanWallpaperPhotos(me) {
  const used = (await ChatPref.distinct('wallpaper', { user: me, wallpaper: /^photo:/ })).map((w) => w.slice(6));
  await Photo.deleteMany({ owner: me, kind: 'wallpaper', key: { $nin: used }, createdAt: { $lt: new Date(Date.now() - 3600e3) } });
}

// ---------- Listen together: YouTube search (needs YOUTUBE_API_KEY; otherwise paste a link) ----------
router.get('/music/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ results: [] });
  try { res.json(await require('../music').search(q)); }
  catch (e) { res.status(502).json({ error: e.message }); }
});

// ---------- Shared: disappearing messages ----------
router.get('/settings/:chat', async (req, res) => {
  const c = await myChat(req.userId, req.params.chat);
  if (!c) return res.status(404).json({ error: 'Chat not found' });
  const key = c.group ? keyFor({ group: c.group._id }) : keyFor({ from: req.userId, to: c.user });
  res.json({ disappearSeconds: await secondsFor(key) });
});

router.put('/settings/:chat', async (req, res) => {
  const s = Number(req.body?.disappearSeconds);
  if (!TIMERS.includes(s)) return res.status(400).json({ error: 'Pick off, 24 hours, 7 days or 90 days' });
  const c = await myChat(req.userId, req.params.chat);
  if (!c) return res.status(404).json({ error: 'Chat not found' });
  if (c.group && !c.group.admins.map(String).includes(String(req.userId))) return res.status(403).json({ error: 'Only group admins can change this.' });
  if (!c.group) {
    const t = await resolveTarget(req.userId, { to: c.user });
    if (t.error) return res.status(403).json({ error: t.error });
  }
  const key = c.group ? keyFor({ group: c.group._id }) : keyFor({ from: req.userId, to: c.user });
  if ((await secondsFor(key)) === s) return res.json({ disappearSeconds: s });
  await setSeconds(key, s, req.userId);

  // A notice in the chat, and live updates for everyone in it
  const me = await User.findById(req.userId).select('name').lean();
  const first = (me?.name || 'Someone').split(' ')[0];
  const text = s ? `⏱️ ${first} turned on disappearing messages. New messages will disappear after ${label(s)}.` : `⏱️ ${first} turned off disappearing messages.`;
  const io = req.app.get('io');
  const msg = await Message.create(c.group
    ? { from: req.userId, group: c.group._id, type: 'system', text, status: 'delivered' }
    : { from: req.userId, to: c.user, type: 'system', text, status: 'read' });
  if (c.group) {
    io.to(groupRoom(c.group._id)).emit('message:new', forUser(msg, null));
    io.to(groupRoom(c.group._id)).emit('chat:settings', { chat: String(c.group._id), disappearSeconds: s });
  } else {
    io.to(String(c.user)).emit('message:new', forUser(msg, c.user));
    io.to(String(req.userId)).emit('message:new', forUser(msg, req.userId));
    io.to(String(c.user)).emit('chat:settings', { chat: String(req.userId), disappearSeconds: s });
    io.to(String(req.userId)).emit('chat:settings', { chat: String(c.user), disappearSeconds: s });
  }
  res.json({ disappearSeconds: s, message: forUser(msg, req.userId) });
});

module.exports = router;
module.exports.prefOut = prefOut;
