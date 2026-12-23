// "Chat Net Bots" console (chatnet.co.in/bots): users create and manage their bots.
// Logged-in users only (requireAuth). Every bot belongs to its creator.
const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Bot = require('../models/Bot');
const User = require('../models/User');
const Message = require('../models/Message');
const { hashToken, newToken, checkWebhookUrl, cleanButtons } = require('../bots/engine');

const router = express.Router();
const COLORS = ['#7c8cff', '#12b8f0', '#8b5cf6', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6'];
const USERNAME = /^[a-z0-9_]{2,16}bot$/; // must end in "bot", e.g. pizza_bot (max 20 chars)
const CMD = /^[a-z0-9_]{1,32}$/;

const str = (v, max) => String(v ?? '').trim().slice(0, max);
async function mine(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(404).json({ error: 'Bot not found' }); return null; }
  const bot = await Bot.findOne({ _id: req.params.id, owner: req.userId });
  if (!bot) { res.status(404).json({ error: 'Bot not found' }); return null; }
  return bot;
}
async function card(bot, extra = {}) {
  const u = await User.findById(bot.user).lean();
  const users = await Message.distinct('from', { to: bot.user });
  return {
    _id: String(bot._id), mode: bot.mode, allowGroups: bot.allowGroups, welcome: bot.welcome, fallback: bot.fallback,
    commands: bot.commands, keywords: bot.keywords, ai: { instructions: bot.ai?.instructions || '' },
    api: { hasToken: !!bot.api?.tokenHash, tokenHint: bot.api?.tokenHint, webhookUrl: bot.api?.webhookUrl || '', lastError: bot.api?.lastError, lastErrorAt: bot.api?.lastErrorAt },
    stats: { ...(bot.stats?.toObject?.() || bot.stats || {}), users: users.length },
    disabled: bot.disabled, disabledReason: bot.disabledReason,
    user: u && { _id: String(u._id), name: u.name, username: u.username, about: u.about, avatarColor: u.avatarColor },
    createdAt: bot.createdAt, ...extra,
  };
}

router.get('/', async (req, res) => {
  const bots = await Bot.find({ owner: req.userId }).sort({ createdAt: -1 });
  res.json({ bots: await Promise.all(bots.map((b) => card(b))) });
});

// Create a bot: name + username ending in "bot"
router.post('/', async (req, res) => {
  const me = await User.findById(req.userId).select('banned isBot').lean();
  if (!me || me.banned || me.isBot) return res.status(403).json({ error: 'Not allowed' });
  const name = str(req.body.name, 40);
  const username = str(req.body.username, 20).toLowerCase().replace(/^@/, '');
  if (name.length < 2) return res.status(400).json({ error: 'Give your bot a name.' });
  if (!USERNAME.test(username)) return res.status(400).json({ error: 'The username must end in “bot” (like pizza_bot), 5–20 letters, numbers or _.' });
  if (await User.exists({ username })) return res.status(409).json({ error: 'That username is taken.' });
  const user = await User.create({
    name, username, isBot: true, botOwner: req.userId, emailVerified: false,
    about: str(req.body.about, 140) || 'A Chat Net bot 🤖', avatarColor: COLORS[Math.floor(Math.random() * COLORS.length)],
  });
  const mode = ['nocode', 'ai', 'api'].includes(req.body.mode) ? req.body.mode : 'nocode';
  const bot = await Bot.create({ user: user._id, owner: req.userId, mode, welcome: `Hi! 👋 I'm ${name}.` });
  res.status(201).json({ bot: await card(bot) });
});

router.get('/:id', async (req, res) => {
  const bot = await mine(req, res); if (!bot) return;
  res.json({ bot: await card(bot) });
});

// Save settings (profile, how it answers, commands, keywords, AI instructions)
router.patch('/:id', async (req, res) => {
  const bot = await mine(req, res); if (!bot) return;
  const b = req.body;
  const userUpdate = {};
  if (b.name !== undefined) { const n = str(b.name, 40); if (n.length < 2) return res.status(400).json({ error: 'Name is too short.' }); userUpdate.name = n; }
  if (b.about !== undefined) userUpdate.about = str(b.about, 140);
  if (Object.keys(userUpdate).length) await User.updateOne({ _id: bot.user }, userUpdate);
  if (['nocode', 'ai', 'api'].includes(b.mode)) bot.mode = b.mode;
  if (typeof b.allowGroups === 'boolean') bot.allowGroups = b.allowGroups;
  if (b.welcome !== undefined) bot.welcome = str(b.welcome, 2000);
  if (b.fallback !== undefined) bot.fallback = str(b.fallback, 2000);
  if (Array.isArray(b.commands)) {
    const seen = new Set();
    const list = [];
    for (const c of b.commands.slice(0, 50)) {
      const command = str(c.command, 32).toLowerCase().replace(/^\//, '');
      if (!command) continue;
      if (!CMD.test(command)) return res.status(400).json({ error: `/${command} isn’t a valid command (letters, numbers, _ only).` });
      if (seen.has(command)) return res.status(400).json({ error: `/${command} is listed twice.` });
      seen.add(command);
      list.push({ command, description: str(c.description, 80), reply: str(c.reply, 2000), buttons: cleanButtons(c.buttons) });
    }
    bot.commands = list;
  }
  if (Array.isArray(b.keywords)) {
    bot.keywords = b.keywords.slice(0, 100).map((k) => ({ words: str(k.words, 200), exact: !!k.exact, reply: str(k.reply, 2000) })).filter((k) => k.words && k.reply);
  }
  if (b.ai && typeof b.ai.instructions === 'string') bot.ai = { instructions: str(b.ai.instructions, 3000) };
  await bot.save();
  res.json({ bot: await card(bot) });
});

// New secret token for the Developer API (shown once; the old one stops working)
router.post('/:id/token', async (req, res) => {
  const bot = await mine(req, res); if (!bot) return;
  const token = newToken(bot.user);
  bot.api = { ...(bot.api?.toObject?.() || {}), tokenHash: hashToken(token), tokenHint: token.slice(-4) };
  await bot.save();
  res.json({ token, bot: await card(bot) });
});

// Webhook: where Chat Net sends messages for this bot (empty = use getUpdates)
router.put('/:id/webhook', async (req, res) => {
  const bot = await mine(req, res); if (!bot) return;
  const url = str(req.body.url, 300);
  const api = bot.api?.toObject?.() || {};
  if (url) {
    const err = await checkWebhookUrl(url);
    if (err) return res.status(400).json({ error: err });
    Object.assign(api, { webhookUrl: url, webhookSecret: api.webhookSecret || crypto.randomBytes(16).toString('hex') });
  } else { delete api.webhookUrl; }
  delete api.lastError; delete api.lastErrorAt;
  bot.api = api;
  await bot.save();
  res.json({ bot: await card(bot, { webhookSecret: url ? api.webhookSecret : undefined }) });
});

router.delete('/:id', async (req, res) => {
  const bot = await mine(req, res); if (!bot) return;
  await User.updateOne({ _id: bot.user }, { banned: true, bannedReason: 'Bot deleted', name: 'Deleted bot', about: '' });
  await Bot.deleteOne({ _id: bot._id });
  res.json({ ok: true });
});

module.exports = router;
