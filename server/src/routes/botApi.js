// Chat Net Bot API (like Telegram's): programmers control a bot with its secret token.
//   GET/POST https://chatnet.co.in/api/bot/<TOKEN>/<method>
// Methods: getMe, sendMessage, getUpdates, setWebhook, deleteWebhook, getWebhookInfo
// Answers are JSON: { ok: true, result } or { ok: false, description }.
//
// Bots only message people who wrote to them first, and groups they're in.
const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Bot = require('../models/Bot');
const BotUpdate = require('../models/BotUpdate');
const User = require('../models/User');
const Group = require('../models/Group');
const Message = require('../models/Message');
const { blockedBetween } = require('../blocking');
const { hashToken, sendAsBot, checkWebhookUrl, allow } = require('../bots/engine');

const router = express.Router();
const fail = (res, status, description) => res.status(status).json({ ok: false, error_code: status, description });

// Find the bot from the token in the address
router.use('/:token', async (req, res, next) => {
  const token = String(req.params.token || '');
  if (!/^[a-f0-9]{24}:[A-Za-z0-9_-]{20,64}$/.test(token)) return fail(res, 401, 'Unauthorized: invalid token');
  if (!allow(`botapi:${token.slice(0, 24)}`, 120, 60000)) return fail(res, 429, 'Too many requests: max 120 per minute');
  const bot = await Bot.findOne({ user: token.slice(0, 24), 'api.tokenHash': hashToken(token) });
  if (!bot) return fail(res, 401, 'Unauthorized: invalid token');
  if (bot.disabled) return fail(res, 403, `This bot was switched off by Chat Net${bot.disabledReason ? `: ${bot.disabledReason}` : ''}`);
  const owner = await User.findById(bot.owner).select('banned').lean();
  if (!owner || owner.banned) return fail(res, 403, 'The bot’s owner account is banned');
  req.bot = bot;
  req.args = { ...req.query, ...(req.body || {}) };
  next();
});

router.all('/:token/getMe', async (req, res) => {
  const u = await User.findById(req.bot.user).lean();
  res.json({ ok: true, result: { id: String(u._id), is_bot: true, name: u.name, username: u.username, mode: req.bot.mode } });
});

// sendMessage { chat_id, text, reply_to_message_id?, buttons?: [{ text, url? }] }
router.all('/:token/sendMessage', async (req, res) => {
  const { chat_id: chatId, text, reply_to_message_id: replyTo } = req.args;
  let buttons = req.args.buttons;
  if (typeof buttons === 'string') { try { buttons = JSON.parse(buttons); } catch { buttons = []; } }
  if (!mongoose.isValidObjectId(chatId)) return fail(res, 400, 'Bad request: chat_id is missing or wrong');
  if (!String(text || '').trim()) return fail(res, 400, 'Bad request: text is empty');
  if (!allow(`botsend:${req.bot._id}`, 60, 60000)) return fail(res, 429, 'Too many requests: max 60 messages per minute');
  const io = req.app.get('io');
  const botId = req.bot.user;
  const g = await Group.findById(chatId).select('members onlyAdminsSend admins').lean();
  if (g) {
    if (!g.members.map(String).includes(String(botId))) return fail(res, 403, 'Forbidden: the bot isn’t in this group');
    if (g.onlyAdminsSend && !g.admins.map(String).includes(String(botId))) return fail(res, 403, 'Forbidden: only group admins can send here');
    const m = await sendAsBot(io, req.bot, { group: chatId, text, buttons, replyTo });
    return res.json({ ok: true, result: { message_id: String(m._id), chat: { id: chatId, type: 'group' } } });
  }
  const person = await User.findById(chatId).select('isBot banned').lean();
  if (!person || person.banned || person.isBot) return fail(res, 400, 'Bad request: chat not found');
  // Only people who started the bot (wrote to it first)
  if (!(await Message.exists({ from: chatId, to: botId }))) return fail(res, 403, 'Forbidden: this person hasn’t started a chat with the bot');
  if (await blockedBetween(botId, chatId)) return fail(res, 403, 'Forbidden: the bot was blocked by this person');
  const m = await sendAsBot(io, req.bot, { to: chatId, text, buttons, replyTo });
  res.json({ ok: true, result: { message_id: String(m._id), chat: { id: chatId, type: 'private' } } });
});

// getUpdates { offset?, timeout? (seconds, max 25), limit? } — for bots without a webhook
router.all('/:token/getUpdates', async (req, res) => {
  if (req.bot.api?.webhookUrl) return fail(res, 409, 'Conflict: a webhook is set; use deleteWebhook first');
  const offset = Number(req.args.offset) || 0;
  const limit = Math.min(100, Math.max(1, Number(req.args.limit) || 100));
  const timeout = Math.min(25, Math.max(0, Number(req.args.timeout) || 0));
  if (offset) await BotUpdate.deleteMany({ bot: req.bot._id, updateId: { $lt: offset } }); // confirmed
  const find = () => BotUpdate.find({ bot: req.bot._id, updateId: { $gte: offset } }).sort({ updateId: 1 }).limit(limit).lean();
  let list = await find();
  const until = Date.now() + timeout * 1000;
  while (!list.length && Date.now() < until && !req.socket.destroyed) { // long polling
    await new Promise((r) => setTimeout(r, 1000));
    list = await find();
  }
  res.json({ ok: true, result: list.map((u) => u.data) });
});

router.all('/:token/setWebhook', async (req, res) => {
  const url = String(req.args.url || '').trim();
  const err = await checkWebhookUrl(url);
  if (err) return fail(res, 400, `Bad request: ${err}`);
  const secret = req.bot.api?.webhookSecret || crypto.randomBytes(16).toString('hex');
  await Bot.updateOne({ _id: req.bot._id }, { 'api.webhookUrl': url, 'api.webhookSecret': secret, $unset: { 'api.lastError': 1 } });
  res.json({ ok: true, result: true, description: 'Webhook was set. Requests carry the header X-ChatNet-Bot-Secret.', secret });
});

router.all('/:token/deleteWebhook', async (req, res) => {
  await Bot.updateOne({ _id: req.bot._id }, { $unset: { 'api.webhookUrl': 1, 'api.lastError': 1 } });
  res.json({ ok: true, result: true });
});

router.all('/:token/getWebhookInfo', async (req, res) => {
  const pending = await BotUpdate.countDocuments({ bot: req.bot._id });
  res.json({ ok: true, result: { url: req.bot.api?.webhookUrl || '', pending_update_count: pending, last_error_message: req.bot.api?.lastError, last_error_date: req.bot.api?.lastErrorAt } });
});

router.all('/:token/:method', (req, res) => fail(res, 404, `Not found: method ${req.params.method} doesn’t exist`));

module.exports = router;
