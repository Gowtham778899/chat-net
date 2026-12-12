const express = require('express');
const mongoose = require('mongoose');
const Ticket = require('../models/Ticket');
const Report = require('../models/Report');
const User = require('../models/User');
const Message = require('../models/Message');

// User side: help & support tickets, and reporting other users
const router = express.Router();

const toAdmins = (req, event, data) => req.app.get('io').of('/admin').to('admins').emit(event, data);

router.get('/tickets', async (req, res) => {
  const tickets = await Ticket.find({ user: req.userId }).sort({ lastActivity: -1 }).limit(50).lean();
  res.json({ tickets });
});

router.get('/tickets/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const t = await Ticket.findOneAndUpdate({ _id: req.params.id, user: req.userId }, { unreadForUser: false }, { new: true }).lean();
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ ticket: t });
});

router.post('/tickets', async (req, res) => {
  const subject = String(req.body.subject || '').trim().slice(0, 120);
  const text = String(req.body.text || '').trim().slice(0, 4000);
  const category = ['account', 'bug', 'calls', 'abuse', 'feedback', 'other'].includes(req.body.category) ? req.body.category : 'other';
  if (!subject || !text) return res.status(400).json({ error: 'Please add a subject and describe the problem.' });
  const open = await Ticket.countDocuments({ user: req.userId, status: { $ne: 'closed' } });
  if (open >= 5) return res.status(429).json({ error: 'You already have 5 open requests. Please wait for a reply.' });
  const t = await Ticket.create({ user: req.userId, subject, category, priority: category === 'abuse' ? 'high' : 'normal', messages: [{ from: 'user', text }] });
  const user = await User.findById(req.userId).select('name username').lean();
  toAdmins(req, 'ticket:new', { _id: t._id, subject, category, user });
  res.status(201).json({ ticket: t });
});

router.post('/tickets/:id/reply', async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 4000);
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const t = await Ticket.findOne({ _id: req.params.id, user: req.userId });
  if (!t) return res.status(404).json({ error: 'Not found' });
  if (t.messages.length >= 100) return res.status(400).json({ error: 'This conversation is too long. Please open a new request.' });
  t.messages.push({ from: 'user', text });
  t.status = 'open';
  t.lastActivity = new Date();
  await t.save();
  const user = await User.findById(req.userId).select('name username').lean();
  toAdmins(req, 'ticket:reply', { _id: t._id, subject: t.subject, user });
  res.json({ ticket: t });
});

const REASONS = ['spam', 'harassment', 'threats', 'terrorism', 'scam', 'nudity', 'fake', 'other'];
router.post('/reports', async (req, res) => {
  const reported = String(req.body.userId || '');
  if (!mongoose.isValidObjectId(reported) || reported === req.userId || !(await User.exists({ _id: reported })))
    return res.status(400).json({ error: 'Unknown user' });
  const reason = REASONS.includes(req.body.reason) ? req.body.reason : null;
  if (!reason) return res.status(400).json({ error: 'Pick a reason' });
  const recent = await Report.countDocuments({ reporter: req.userId, createdAt: { $gte: new Date(Date.now() - 3600000) } });
  if (recent >= 10) return res.status(429).json({ error: 'Too many reports. Please try again later.' });
  let message;
  if (req.body.messageId && mongoose.isValidObjectId(req.body.messageId)) {
    const m = await Message.findById(req.body.messageId).select('from to').lean();
    if (m && String(m.from) === reported && String(m.to) === req.userId) message = m._id;
  }
  const r = await Report.create({ reporter: req.userId, reported, reason, message, details: String(req.body.details || '').trim().slice(0, 1000) });
  const [by, who] = await Promise.all([User.findById(req.userId).select('name username').lean(), User.findById(reported).select('name username').lean()]);
  toAdmins(req, 'report:new', { _id: r._id, reason, reporter: by, reported: who });
  res.status(201).json({ ok: true });
});

// ---------- Guests (not logged in): raise a concern from the login page ----------
const { checkCaptcha } = require('../captcha');
const publicRouter = express.Router();
const ipHits = new Map();
publicRouter.post('/tickets', async (req, res) => {
  try {
    const now = Date.now();
    const hits = (ipHits.get(req.ip) || []).filter((t) => now - t < 3600000);
    if (hits.length >= 5) return res.status(429).json({ error: 'You have sent several concerns already. Please wait an hour and try again.' });
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });
    const name = String(req.body.name || '').trim().slice(0, 60);
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
    const subject = String(req.body.subject || '').trim().slice(0, 120);
    const text = String(req.body.text || '').trim().slice(0, 4000);
    const category = ['account', 'bug', 'calls', 'abuse', 'feedback', 'other'].includes(req.body.category) ? req.body.category : 'other';
    if (!name) return res.status(400).json({ error: 'Please enter your name.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email so we can reply.' });
    if (!subject || text.length < 5) return res.status(400).json({ error: 'Please add a subject and describe the problem.' });
    hits.push(now);
    ipHits.set(req.ip, hits);
    const t = await Ticket.create({ guest: { name, email }, subject, category, priority: category === 'abuse' || category === 'account' ? 'high' : 'normal', messages: [{ from: 'user', text }] });
    toAdmins(req, 'ticket:new', { _id: t._id, subject, category, user: { name, username: `${name} (guest)` } });
    res.status(201).json({ ok: true, ref: String(t._id).slice(-6).toUpperCase() });
  } catch (err) {
    console.error('guest ticket:', err.message);
    res.status(500).json({ error: 'Could not send your concern. Please try again.' });
  }
});

module.exports = router;
module.exports.publicRouter = publicRouter;
