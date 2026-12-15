const express = require('express');
const mongoose = require('mongoose');
const ScheduledMessage = require('../models/ScheduledMessage');
const { resolveTarget } = require('../chat');
const { deliver } = require('../scheduler');

// Messages written now, sent later
const router = express.Router();
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = router[m].bind(router);
  router[m] = (p, ...hs) => orig(p, ...hs.map((h) => (h.length >= 4 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch((err) => {
    console.error('scheduled:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }))));
}

const MAX_PENDING = 50;
const shape = (j) => ({ _id: String(j._id), to: j.to && String(j.to), group: j.group && String(j.group), text: j.text, sendAt: j.sendAt, status: j.status, error: j.error });

function parseWhen(v) {
  const t = new Date(v);
  if (isNaN(t)) return { error: 'Pick a date and time.' };
  if (t.getTime() < Date.now() + 30 * 1000) return { error: 'Pick a time at least a minute from now.' };
  if (t.getTime() > Date.now() + 366 * 86400000) return { error: 'You can schedule up to one year ahead.' };
  return { at: t };
}

router.get('/', async (req, res) => {
  const filter = { from: req.userId, status: { $in: ['pending', 'sending'] } };
  const chat = req.query.chat;
  if (chat && mongoose.isValidObjectId(chat)) filter.$or = [{ to: chat }, { group: chat }];
  const jobs = await ScheduledMessage.find(filter).sort({ sendAt: 1 }).limit(MAX_PENDING).lean();
  res.json({ scheduled: jobs.map(shape) });
});

router.post('/', async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 4000);
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  const w = parseWhen(req.body.sendAt);
  if (w.error) return res.status(400).json({ error: w.error });
  const t = await resolveTarget(req.userId, { to: req.body.to, group: req.body.group });
  if (t.error) return res.status(t.blocked ? 403 : 400).json({ error: t.error });
  if ((await ScheduledMessage.countDocuments({ from: req.userId, status: 'pending' })) >= MAX_PENDING)
    return res.status(400).json({ error: `You can keep up to ${MAX_PENDING} scheduled messages. Delete one first.` });
  const job = await ScheduledMessage.create({ from: req.userId, ...(t.group ? { group: t.group } : { to: t.to }), text, sendAt: w.at });
  res.status(201).json({ scheduled: shape(job) });
});

const mine = async (req, res) => {
  const j = mongoose.isValidObjectId(req.params.id) ? await ScheduledMessage.findOne({ _id: req.params.id, from: req.userId, status: 'pending' }) : null;
  if (!j) res.status(404).json({ error: 'That scheduled message was already sent or deleted.' });
  return j;
};

router.patch('/:id', async (req, res) => {
  const j = await mine(req, res);
  if (!j) return;
  if (req.body.text !== undefined) {
    const text = String(req.body.text).trim().slice(0, 4000);
    if (!text) return res.status(400).json({ error: 'The message can’t be empty.' });
    j.text = text;
  }
  if (req.body.sendAt !== undefined) {
    const w = parseWhen(req.body.sendAt);
    if (w.error) return res.status(400).json({ error: w.error });
    j.sendAt = w.at;
  }
  await j.save();
  res.json({ scheduled: shape(j) });
});

router.delete('/:id', async (req, res) => {
  const j = await mine(req, res);
  if (!j) return;
  j.status = 'cancelled';
  await j.save();
  res.json({ ok: true });
});

router.post('/:id/send-now', async (req, res) => {
  const j = await mine(req, res);
  if (!j) return;
  j.status = 'sending';
  await j.save();
  await deliver(req.app.get('io'), j);
  res.json({ ok: j.status === 'sent', error: j.error });
});

module.exports = router;
