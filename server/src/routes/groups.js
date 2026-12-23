const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const Group = require('../models/Group');
const User = require('../models/User');
const Message = require('../models/Message');
const Photo = require('../models/Photo');
const { blockedBetween } = require('../blocking');
const { groupRoom, forUser } = require('../chat');
const { groupCard } = require('./messages');

const router = express.Router();
const MAX_MEMBERS = 256;

// Express 4 doesn't catch async errors: answer 500 instead of crashing
for (const m of ['get', 'post', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('groups:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}

const ids = (arr) => (arr || []).map(String);
const isMember = (g, u) => ids(g.members).includes(String(u));
const isAdmin = (g, u) => ids(g.admins).includes(String(u));
const nameOf = async (id) => (await User.findById(id).select('name').lean())?.name || 'Someone';

// Load the group from :id and check I'm in it (and an admin, if needed)
const load = (adminOnly) => async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Group not found' });
  const g = await Group.findById(req.params.id);
  if (!g || !isMember(g, req.userId)) return res.status(404).json({ error: 'Group not found' });
  if (adminOnly && !isAdmin(g, req.userId)) return res.status(403).json({ error: 'Only group admins can do that.' });
  req.group = g;
  next();
};

// Small grey notes in the chat, e.g. "Priya added Rahul"
async function systemMsg(io, g, text) {
  const m = await Message.create({ from: g.createdBy, group: g._id, type: 'system', text, status: 'delivered' });
  io.to(groupRoom(g._id)).emit('message:new', forUser(m, null));
  return m;
}
async function broadcastCard(io, g) {
  const card = await groupCard(g.toObject ? g.toObject() : g);
  io.to(groupRoom(g._id)).emit('group:update', card);
  return card;
}

// Which of these people can be added (real users, not blocked either way)
async function addable(me, userIds) {
  const wanted = [...new Set(ids(userIds))].filter((id) => mongoose.isValidObjectId(id) && id !== String(me));
  const users = await User.find({ _id: { $in: wanted }, banned: { $ne: true } }).select('_id isBot').lean();
  const ok = [];
  for (const u of users) {
    if (await blockedBetween(me, u._id)) continue;
    // Bots join only if their creator allows groups and Chat Net hasn't switched them off
    if (u.isBot && !(await require('../models/Bot').exists({ user: u._id, allowGroups: true, disabled: { $ne: true } }))) continue;
    ok.push(String(u._id));
  }
  return ok;
}

// ---------- Create ----------
router.post('/', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: 'Please give the group a name.' });
  const members = await addable(req.userId, req.body.members);
  if (!members.length) return res.status(400).json({ error: 'Add at least one person.' });
  if (members.length + 1 > MAX_MEMBERS) return res.status(400).json({ error: `Groups can have up to ${MAX_MEMBERS} people.` });
  const g = await Group.create({
    name, about: String(req.body.about || '').slice(0, 300), createdBy: req.userId,
    members: [req.userId, ...members], admins: [req.userId], reads: [{ user: req.userId, at: new Date() }],
  });
  const io = req.app.get('io');
  for (const u of g.members) io.in(String(u)).socketsJoin(groupRoom(g._id));
  await systemMsg(io, g, `${await nameOf(req.userId)} created the group “${name}”`);
  const card = await broadcastCard(io, g);
  res.status(201).json({ group: card });
});

router.get('/:id', load(false), async (req, res) => res.json({ group: await groupCard(req.group.toObject()) }));

// ---------- Edit info (admins) ----------
router.patch('/:id', load(true), async (req, res) => {
  const g = req.group;
  const io = req.app.get('io');
  const who = await nameOf(req.userId);
  if (typeof req.body.name === 'string') {
    const name = req.body.name.trim().slice(0, 60);
    if (!name) return res.status(400).json({ error: 'Group name can’t be empty.' });
    if (name !== g.name) { g.name = name; await g.save(); await systemMsg(io, g, `${who} changed the group name to “${name}”`); }
  }
  if (typeof req.body.about === 'string') { g.about = req.body.about.slice(0, 300); await g.save(); }
  if (typeof req.body.onlyAdminsSend === 'boolean' && req.body.onlyAdminsSend !== g.onlyAdminsSend) {
    g.onlyAdminsSend = req.body.onlyAdminsSend;
    await g.save();
    await systemMsg(io, g, g.onlyAdminsSend ? `${who} changed settings so only admins can send messages` : `${who} changed settings so everyone can send messages`);
  }
  res.json({ group: await broadcastCard(io, g) });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 }, fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(f.mimetype)) });
router.post('/:id/photo', load(true), upload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a JPG, PNG or WebP image (max 2 MB).' });
  const g = req.group;
  const key = crypto.randomBytes(16).toString('hex');
  await Photo.create({ key, owner: req.userId, mime: req.file.mimetype, data: req.file.buffer });
  if (g.photoKey) await Photo.deleteOne({ key: g.photoKey });
  g.photoKey = key;
  g.avatarUrl = `/api/media/photo/${key}`;
  await g.save();
  const io = req.app.get('io');
  await systemMsg(io, g, `${await nameOf(req.userId)} changed the group photo`);
  res.json({ group: await broadcastCard(io, g) });
});
router.delete('/:id/photo', load(true), async (req, res) => {
  const g = req.group;
  if (g.photoKey) await Photo.deleteOne({ key: g.photoKey });
  g.photoKey = undefined; g.avatarUrl = undefined;
  await g.save();
  res.json({ group: await broadcastCard(req.app.get('io'), g) });
});

// ---------- Members (admins) ----------
router.post('/:id/members', load(true), async (req, res) => {
  const g = req.group;
  const fresh = (await addable(req.userId, req.body.userIds)).filter((id) => !isMember(g, id));
  if (!fresh.length) return res.status(400).json({ error: 'No one new to add.' });
  if (g.members.length + fresh.length > MAX_MEMBERS) return res.status(400).json({ error: `Groups can have up to ${MAX_MEMBERS} people.` });
  g.members.push(...fresh);
  await g.save();
  const io = req.app.get('io');
  for (const u of fresh) io.in(u).socketsJoin(groupRoom(g._id));
  const names = (await User.find({ _id: { $in: fresh } }).select('name').lean()).map((u) => u.name);
  await systemMsg(io, g, `${await nameOf(req.userId)} added ${names.join(', ')}`);
  res.json({ group: await broadcastCard(io, g) });
});

async function removeMember(io, g, userId, text) {
  g.members = g.members.filter((m) => String(m) !== String(userId));
  g.admins = g.admins.filter((m) => String(m) !== String(userId));
  g.reads = (g.reads || []).filter((r) => String(r.user) !== String(userId));
  if (!g.members.length) {
    // Last person left: remove the group
    await Message.deleteMany({ group: g._id });
    if (g.photoKey) await Photo.deleteOne({ key: g.photoKey });
    await Group.deleteOne({ _id: g._id });
    io.in(String(userId)).socketsLeave(groupRoom(g._id));
    io.to(String(userId)).emit('group:removed', { _id: String(g._id) });
    return null;
  }
  if (!g.admins.length) g.admins = [g.members[0]]; // always keep an admin
  await g.save();
  io.in(String(userId)).socketsLeave(groupRoom(g._id));
  io.to(String(userId)).emit('group:removed', { _id: String(g._id) });
  await systemMsg(io, g, text);
  return broadcastCard(io, g);
}

router.delete('/:id/members/:userId', load(true), async (req, res) => {
  const g = req.group;
  const target = req.params.userId;
  if (target === String(req.userId)) return res.status(400).json({ error: 'Use “Exit group” to leave.' });
  if (!isMember(g, target)) return res.status(404).json({ error: 'Not in this group' });
  if (String(g.createdBy) === target && String(g.createdBy) !== String(req.userId) && isAdmin(g, target))
    return res.status(403).json({ error: 'You can’t remove the group creator.' });
  const card = await removeMember(req.app.get('io'), g, target, `${await nameOf(req.userId)} removed ${await nameOf(target)}`);
  res.json({ group: card });
});

router.post('/:id/leave', load(false), async (req, res) => {
  const card = await removeMember(req.app.get('io'), req.group, req.userId, `${await nameOf(req.userId)} left`);
  res.json({ ok: true, group: card });
});

// ---------- Admins ----------
router.post('/:id/admins/:userId', load(true), async (req, res) => {
  const g = req.group;
  if (!isMember(g, req.params.userId)) return res.status(404).json({ error: 'Not in this group' });
  if (!isAdmin(g, req.params.userId)) { g.admins.push(req.params.userId); await g.save(); }
  res.json({ group: await broadcastCard(req.app.get('io'), g) });
});
router.delete('/:id/admins/:userId', load(true), async (req, res) => {
  const g = req.group;
  if (String(g.createdBy) === req.params.userId && String(req.userId) !== req.params.userId) return res.status(403).json({ error: 'The group creator stays an admin.' });
  if (g.admins.length === 1 && isAdmin(g, req.params.userId)) return res.status(400).json({ error: 'A group needs at least one admin.' });
  g.admins = g.admins.filter((a) => String(a) !== req.params.userId);
  await g.save();
  res.json({ group: await broadcastCard(req.app.get('io'), g) });
});

module.exports = router;
