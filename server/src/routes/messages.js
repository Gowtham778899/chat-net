const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const Message = require('../models/Message');
const User = require('../models/User');
const VoiceNote = require('../models/VoiceNote');
const Group = require('../models/Group');
const { resolveTarget, forUser, groupRoom, canSee, isViewOnce, sid } = require('../chat');
const { chatReadable, lockedChatIds } = require('../chatlock');
const { maybeAutoReply } = require('../focus');
const { scanMessage } = require('../admin/moderation');
const { isConnected } = require('../presence');
const StoredFile = require('../models/StoredFile');
const ChatPref = require('../models/ChatPref');
const { notExpired, keyFor, secondsFor } = require('../disappear');
const FileChunk = require('../models/FileChunk');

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

// Chat photos are stored in MongoDB (Render's disk is wiped on every restart)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.mimetype)),
});
const Photo = require('../models/Photo');

// Chat list: one row per person / group, with last message and unread count
router.get('/conversations', async (req, res) => {
  const me = new mongoose.Types.ObjectId(req.userId);
  const rows = await Message.aggregate([
    { $match: { $or: [{ from: me }, { to: me }], group: { $exists: false }, hiddenFor: { $ne: me }, $and: [notExpired()] } },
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
  ]);

  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } });
  const byId = new Map(users.map((u) => [u._id.toString(), u]));
  const conversations = rows
    .filter((r) => byId.has(r._id.toString()))
    .map((r) => ({ user: byId.get(r._id.toString()).toCard(), lastMessage: forUser(r.lastMessage, req.userId), unread: r.unread }));

  // Groups I'm in
  const groups = await Group.find({ members: req.userId }).lean();
  for (const g of groups) {
    const last = await Message.findOne({ group: g._id, hiddenFor: { $ne: req.userId }, $and: [notExpired()] }).sort({ createdAt: -1 }).lean();
    const readAt = (g.reads || []).find((r) => String(r.user) === String(req.userId))?.at || new Date(0);
    const unread = await Message.countDocuments({ group: g._id, from: { $ne: req.userId }, type: { $ne: 'system' }, createdAt: { $gt: readAt }, $and: [notExpired()] });
    // Unread messages that @mention me (shown as an @ badge, even when the group is muted)
    const mentions = unread ? await Message.countDocuments({ group: g._id, from: { $ne: req.userId }, createdAt: { $gt: readAt }, mentions: req.userId, $and: [notExpired()] }) : 0;
    conversations.push({ user: await groupCard(g), lastMessage: forUser(last, req.userId), unread, mentions });
  }
  // Secret chats: no preview in the list
  const locked = new Set(await lockedChatIds(req.userId));
  const shown = conversations.map((c) => {
    if (!locked.has(String(c.user._id))) return c;
    const l = c.lastMessage;
    return { ...c, locked: true, lastMessage: l && { _id: l._id, from: l.from, createdAt: l.createdAt, type: 'text', text: '🔒 Secret chat', masked: true, status: l.status } };
  });
  // My pin / mute / archive / wallpaper for each chat, and its disappearing-messages timer
  const prefs = new Map((await ChatPref.find({ user: req.userId }).lean()).map((p) => [p.chat, p]));
  const { prefOut } = require('./chats');
  for (const c of shown) {
    c.prefs = prefOut(prefs.get(String(c.user._id)));
    c.disappear = await secondsFor(c.user.isGroup ? keyFor({ group: c.user._id }) : keyFor({ from: req.userId, to: c.user._id }));
  }
  const at = (c) => new Date(c.lastMessage?.createdAt || c.user.createdAt || 0).getTime();
  shown.sort((a, b) => at(b) - at(a));
  res.json({ conversations: shown, defaultWallpaper: prefs.get('default')?.wallpaper || null });
});

// A group, shaped like a contact so the chat screens can show it
async function groupCard(g) {
  const members = await User.find({ _id: { $in: g.members } });
  return {
    _id: String(g._id), isGroup: true, name: g.name, about: g.about, avatarUrl: g.avatarUrl, createdAt: g.createdAt,
    createdBy: String(g.createdBy), onlyAdminsSend: !!g.onlyAdminsSend,
    admins: (g.admins || []).map(String),
    members: members.map((u) => u.toCard()),
  };
}
router.groupCard = groupCard;

// My starred messages, newest first
router.get('/starred', async (req, res) => {
  const msgs = await Message.find({ starredBy: req.userId, deleted: { $ne: true }, hiddenFor: { $ne: req.userId } }).sort({ createdAt: -1 }).limit(200).lean();
  const myGroups = new Set((await Group.find({ members: req.userId }).select('_id').lean()).map((g) => String(g._id)));
  const locked = new Set(await lockedChatIds(req.userId));
  const chatKey = (m) => (m.group ? String(m.group) : String(m.from) === String(req.userId) ? String(m.to) : String(m.from));
  const visible = msgs.filter((m) => (!m.group || myGroups.has(String(m.group))) && !locked.has(chatKey(m)));
  const userIds = new Set();
  visible.forEach((m) => { userIds.add(String(m.from)); if (m.to) userIds.add(String(m.to)); });
  const users = new Map((await User.find({ _id: { $in: [...userIds] } })).map((u) => [String(u._id), u.toCard()]));
  const groups = new Map((await Group.find({ _id: { $in: [...new Set(visible.filter((m) => m.group).map((m) => String(m.group)))] } }).lean()).map((g) => [String(g._id), g]));
  const out = [];
  for (const m of visible) {
    const chat = m.group ? groups.get(String(m.group)) && (await groupCard(groups.get(String(m.group)))) : users.get(String(m.from) === String(req.userId) ? String(m.to) : String(m.from));
    if (chat) out.push({ message: forUser(m, req.userId), chat, sender: users.get(String(m.from)) });
  }
  res.json({ starred: out });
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
  if (!(await chatReadable(req, res, other))) return;
  const messages = await Message.find({
    $or: [
      { from: req.userId, to: other },
      { from: other, to: req.userId },
    ],
    hiddenFor: { $ne: req.userId },
    $and: [notExpired()],
  })
    .sort({ createdAt: -1 })
    .limit(300);
  res.json({ messages: messages.reverse().map((m) => forUser(m, req.userId)) });
});

// Messages in a group I'm in (latest 300)
router.get('/group/:groupId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.groupId)) return res.status(404).json({ error: 'Not found' });
  const g = await Group.findById(req.params.groupId).lean();
  if (!g || !g.members.map(String).includes(String(req.userId))) return res.status(404).json({ error: 'Not found' });
  if (!(await chatReadable(req, res, g._id))) return;
  const messages = await Message.find({ group: g._id, hiddenFor: { $ne: req.userId }, $and: [notExpired()] }).sort({ createdAt: -1 }).limit(300);
  res.json({ messages: messages.reverse().map((m) => forUser(m, req.userId)), group: await groupCard(g) });
});

function sendOut(req, message, t) {
  const io = req.app.get('io');
  const out = forUser(message, req.userId);
  if (t.group) io.to(groupRoom(t.group)).emit('message:new', out);
  else io.to(t.to).to(String(req.userId)).emit('message:new', out);
  require('../bots/engine').onMessage(io, message); // photos, voice notes, files go to Developer-API bots
}

// Send a photo
router.post('/image', notMuted, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a photo (max 8 MB)' });
  const t = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
  if (t.error) return res.status(t.blocked ? 403 : 400).json({ error: t.error });
  const key = crypto.randomBytes(16).toString('hex');
  // View once / timed photo: kept private, handed out once per person (never by the public photo link)
  const mode = String(req.body.viewOnce || '');
  const once = ['once', '5', '10', '30'].includes(mode);
  await Photo.create({ key, owner: req.userId, mime: req.file.mimetype, data: req.file.buffer, private: once });

  const message = await Message.create({
    from: req.userId,
    ...(t.group ? { group: t.group } : { to: t.to }),
    type: 'image',
    ...(once
      ? { viewOnce: { seconds: mode === 'once' ? 0 : Number(mode), key, openedBy: [], expired: false } }
      : { imageUrl: `/api/media/photo/${key}`, text: (req.body.caption || '').slice(0, 1000) }),
    status: t.group || isConnected(t.to) ? 'delivered' : 'sent',
  });
  sendOut(req, message, t);
  if (!t.group) maybeAutoReply(req.app.get('io'), message);
  if (message.text) scanMessage(req.app.get('io'), Object.assign(message.toObject(), { type: 'text' }));
  res.status(201).json({ message: forUser(message, req.userId) });
});

// Send a voice message (recorded in the browser)
const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 26 * 1024 * 1024 }, // up to 30 minutes
  fileFilter: (req, file, cb) => cb(null, /^(audio|video)\/(webm|ogg|mp4|mpeg|aac|x-m4a|m4a|wav)/.test(file.mimetype)),
});

router.post('/voice', notMuted, voiceUpload.single('audio'), async (req, res) => {
  if (!req.file || !req.file.size) return res.status(400).json({ error: 'No recording received' });
  const maxSec = 30 * 60; // voice messages can be up to 30 minutes
  if (Number(req.body.duration) > maxSec + 5) return res.status(413).json({ error: 'Voice messages can be up to 30 minutes.' });
  const t = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
  if (t.error) return res.status(t.blocked ? 403 : 400).json({ error: t.error });

  const key = crypto.randomBytes(18).toString('hex');
  await VoiceNote.create({ key, owner: req.userId, mime: req.file.mimetype.replace(/^video\//, 'audio/'), data: req.file.buffer });
  const duration = Math.max(1, Math.min(maxSec, Math.round(Number(req.body.duration) || 1)));

  const message = await Message.create({
    from: req.userId,
    ...(t.group ? { group: t.group } : { to: t.to }),
    type: 'audio',
    audioUrl: `/api/media/voice/${key}`,
    media: { duration },
    status: t.group || isConnected(t.to) ? 'delivered' : 'sent',
  });
  sendOut(req, message, t);
  if (!t.group) maybeAutoReply(req.app.get('io'), message);
  res.status(201).json({ message: forUser(message, req.userId) });
});

// ---------- Documents (PDF, Word, PowerPoint, Excel, text, zip) ----------
// Anyone can send them (up to 25 MB). Anyone in the chat can download them.
const DOC_TYPES = /^(application\/(pdf|msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation|spreadsheetml\.sheet)|vnd\.ms-(powerpoint|excel)|zip|x-zip-compressed|vnd\.oasis\.opendocument\.(text|presentation|spreadsheet)|rtf)|text\/(plain|csv|markdown)|image\/(jpeg|png|webp))$/;
const CHUNK = 1024 * 1024;
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } }).single('file');
const safeName = (n) => String(n || 'file').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 150) || 'file';

router.post('/file', notMuted, (req, res, next) => docUpload(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Documents can be up to 25 MB.' });
  if (err) return res.status(400).json({ error: 'Couldn’t read that file.' });
  next();
}), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a document.' });
    if (!DOC_TYPES.test(req.file.mimetype)) return res.status(400).json({ error: 'You can send PDF, Word, PowerPoint, Excel, text, CSV and ZIP files.' });
    const t = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
    if (t.error) return res.status(t.blocked ? 403 : 400).json({ error: t.error });
    const key = crypto.randomBytes(18).toString('hex');
    const name = safeName(req.file.originalname);
    const chunks = Math.ceil(req.file.size / CHUNK);
    for (let n = 0; n < chunks; n++) await FileChunk.create({ key, n, data: req.file.buffer.subarray(n * CHUNK, (n + 1) * CHUNK) });
    await StoredFile.create({ key, owner: req.userId, name, mime: req.file.mimetype, size: req.file.size, chunks });
    const caption = String(req.body.caption || '').trim().slice(0, 700);
    const message = await Message.create({
      from: req.userId, ...(t.group ? { group: t.group } : { to: t.to }), type: 'file', text: caption,
      file: { key, name, size: req.file.size, mime: req.file.mimetype },
      status: t.group || isConnected(t.to) ? 'delivered' : 'sent',
    });
    sendOut(req, message, t);
    if (!t.group) maybeAutoReply(req.app.get('io'), message);
    res.status(201).json({ message: forUser(message, req.userId) });
  } catch (err) { console.error('file:', err.message); res.status(500).json({ error: 'Could not send the file.' }); }
});

// Download: only people who can see a message with this file
router.get('/file/:key', async (req, res) => {
  try {
    const key = String(req.params.key);
    const f = /^[a-f0-9]{36}$/.test(key) && (await StoredFile.findOne({ key }).lean());
    if (!f) return res.status(404).json({ error: 'File not found' });
    const msgs = await Message.find({ type: 'file', 'file.key': key, deleted: { $ne: true }, removedByAdmin: { $ne: true } }).limit(30);
    let ok = false;
    for (const m of msgs) if (await canSee(req.userId, m)) { ok = true; break; }
    if (!ok) return res.status(404).json({ error: 'File not found' });
    res.set({ 'Content-Type': f.mime, 'Content-Length': String(f.size), 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    for (let n = 0; n < f.chunks; n++) {
      const c = await FileChunk.findOne({ key, n }).lean();
      if (!c) break;
      res.write(Buffer.from(c.data.buffer || c.data));
    }
    res.end();
  } catch (err) { console.error('file get:', err.message); if (!res.headersSent) res.status(500).json({ error: 'Could not download.' }); else res.end(); }
});

// Open a view-once / timed photo. It can be opened ONCE per person: the picture is sent only now.
router.post('/:id/open', async (req, res) => {
  const me = String(req.userId);
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const m = await Message.findById(req.params.id);
  if (!m || !isViewOnce(m) || m.deleted || m.removedByAdmin || !(await canSee(me, m))) return res.status(404).json({ error: 'Not found' });
  if (String(m.from) === me) return res.status(403).json({ error: 'You can’t open your own view-once photo.' });
  if (!(await chatReadable(req, res, m.group ? m.group : m.from))) return;
  if (m.viewOnce.expired || (m.viewOnce.openedBy || []).map(String).includes(me)) return res.status(410).json({ error: 'You already opened this photo.' });

  const photo = await Photo.findOne({ key: m.viewOnce.key }).lean();
  if (!photo) return res.status(410).json({ error: 'This photo is no longer available.' });
  const claimed = await Message.updateOne({ _id: m._id, 'viewOnce.openedBy': { $ne: me } }, { $addToSet: { 'viewOnce.openedBy': me } });
  if (!claimed.modifiedCount && !claimed.nModified) return res.status(410).json({ error: 'You already opened this photo.' });

  // Everyone who can open it has? Then delete the picture for good.
  const fresh = await Message.findById(m._id);
  const recipients = m.group ? Math.max(0, ((await Group.findById(m.group).select('members').lean())?.members?.length || 1) - 1) : 1;
  const done = (fresh.viewOnce.openedBy || []).length >= recipients;
  if (done) {
    fresh.viewOnce.expired = true;
    fresh.viewOnce.key = undefined;
    await fresh.save();
    Photo.deleteOne({ key: photo.key }).catch(() => {});
  }
  const io = req.app.get('io');
  const patch = { _id: String(m._id), viewOnce: { seconds: fresh.viewOnce.seconds || 0, openedBy: fresh.viewOnce.openedBy.map(String), expired: !!fresh.viewOnce.expired } };
  const rooms = m.group ? [groupRoom(m.group)] : [String(m.to), String(m.from)];
  rooms.reduce((t, r) => t.to(r), io).emit('message:patch', patch);

  const d = photo.data;
  const buf = Buffer.isBuffer(d) ? d : d?.buffer ? Buffer.from(d.buffer) : Buffer.from(d?.data || []);
  res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'no-store', 'Content-Length': buf.length, 'X-View-Seconds': String(m.viewOnce.seconds || 0) });
  res.end(buf);
});

router.notMuted = notMuted;
module.exports = router;
