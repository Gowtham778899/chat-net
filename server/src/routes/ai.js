const express = require('express');
const mongoose = require('mongoose');
const LIBRARY = require('../ai-library');
const Message = require('../models/Message');
const Group = require('../models/Group');
const { hasAI, askAI, parseJSON, fence, DATA_RULE } = require('../aiClient');
const { canSee, chatAccess, chatLines, sid } = require('../chat');
const { chatReadable } = require('../chatlock');

/*
  AI message helper.
  Works out of the box with a built-in set of lines. For real AI suggestions that
  fit your conversation, add ONE of these to server/.env (and Render → Environment):

    ANTHROPIC_API_KEY=sk-ant-...        (https://console.anthropic.com)
    GEMINI_API_KEY=...                  (free key: https://aistudio.google.com/apikey)

  Optional: AI_MODEL to pick a different model.
*/

const router = express.Router();

const CATEGORIES = {
  flirty: 'playful, sweet, flirty lines (charming and respectful, never crude or explicit)',
  polite: 'polite, kind requests asking for something (a favour, help, time, a call back)',
  friendly: 'warm, friendly, casual messages to start or keep a chat going',
  apology: 'sincere apologies to make things right',
  wishes: 'wishes: good morning, good night, birthday, festival, exam luck',
  formal: 'formal, respectful messages for a teacher, mentor, manager or elder',
  reply: 'natural replies to the last message in the conversation',
};
const RECIPIENTS = { boy: 'a boy / guy', girl: 'a girl', any: 'anyone' };

// Simple limit: 20 requests per minute per user
const hits = new Map();
function limited(userId) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(userId, list);
  return list.length > 20;
}

const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);

function builtin(category, recipient) {
  const set = LIBRARY[category] || LIBRARY.friendly;
  const pool = [...(set[recipient] || []), ...(set.any || [])];
  return shuffle(pool).slice(0, 5);
}

function buildPrompt({ category, recipient, topic, language, context }) {
  const convo = context.length
    ? context.map((m) => `${m.mine ? 'Me' : 'Them'}: ${m.text}`).join('\n')
    : '(no messages yet)';
  return `You help a user of a chat app write messages. Write 5 different short chat messages the user could send.

Type: ${CATEGORIES[category]}
Sending to: ${RECIPIENTS[recipient]}
${topic ? `What the user wants to say: ${topic}\n` : ''}Language/style: ${language || 'natural, casual English (Indian English is fine)'}

Recent chat (most recent last):
${convo}

Rules:
- Each message 1-2 sentences, sounds like a real person texting, emojis are fine but don't overdo them.
- Make them different from each other in tone and wording.
- Flirty lines must stay sweet, witty and respectful: nothing sexual, crude, pushy or manipulative.
- If the chat shows the other person is uncomfortable or not interested, write kind, respectful messages instead of flirting.
- Reply ONLY with a JSON array of 5 strings, no other text.`;
}

function parseList(text) {
  const match = (text || '').match(/\[[\s\S]*\]/);
  if (!match) return null;
  try {
    const arr = JSON.parse(match[0]);
    const out = arr.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, 400));
    return out.length ? out.slice(0, 5) : null;
  } catch {
    return null;
  }
}

router.get('/status', (req, res) => {
  res.json({ ai: hasAI() });
});

router.post('/suggest', async (req, res) => {
  const category = CATEGORIES[req.body.category] ? req.body.category : 'friendly';
  const recipient = RECIPIENTS[req.body.recipient] ? req.body.recipient : 'any';
  const topic = (req.body.topic || '').toString().slice(0, 300).trim();
  const language = (req.body.language || '').toString().slice(0, 60).trim();
  const context = (Array.isArray(req.body.context) ? req.body.context : [])
    .slice(-10)
    .map((m) => ({ mine: !!m.mine, text: (m.text || '').toString().slice(0, 300) }))
    .filter((m) => m.text);

  if (limited(req.userId)) return res.status(429).json({ error: 'Slow down a little — try again in a minute.' });

  if (hasAI()) {
    try {
      const prompt = buildPrompt({ category, recipient, topic, language, context });
      const text = await askAI(prompt, { json: true });
      const suggestions = parseList(text);
      if (suggestions) return res.json({ suggestions, source: 'ai' });
    } catch (err) {
      console.error('AI suggest failed:', err.message);
    }
  }
  res.json({ suggestions: builtin(category, recipient), source: 'builtin' });
});


// ---------- Smart replies, translation and chat summary (read the chat on the server, never trust the browser) ----------
const limitedBy = (kind, userId, max) => {
  const key = `${kind}:${userId}`;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
};

// A message I'm allowed to see, plus the chat it belongs to
async function loadMessage(req, res) {
  const id = req.body.messageId;
  const m = mongoose.isValidObjectId(id) ? await Message.findById(id).lean() : null;
  if (!m || m.deleted || m.removedByAdmin || m.type !== 'text' || !m.text || !(await canSee(req.userId, m))) {
    res.status(404).json({ error: 'That message isn’t available.' });
    return null;
  }
  const chatId = m.group ? sid(m.group) : sid(m.from) === String(req.userId) ? sid(m.to) : sid(m.from);
  if (!(await chatReadable(req, res, chatId))) return null;
  return { m, chatId };
}

// Plain fallback when there's no AI key: a few sensible answers by the kind of message
function quickReplies(text) {
  const t = text.toLowerCase();
  if (/\b(thanks|thank you|thx|tq)\b/.test(t)) return { polite: 'You’re most welcome! Happy to help 🙏', casual: 'No problem 😊', funny: 'Anytime — I accept payment in biryani 😄' };
  if (/\b(sorry|my bad|apolog)/.test(t)) return { polite: 'No worries at all, thanks for telling me.', casual: 'It’s okay, don’t stress 🙂', funny: 'You’re forgiven. This time. 😌' };
  if (/\b(happy birthday|congrat|all the best|good luck)/.test(t)) return { polite: 'Thank you so much, that means a lot! 🙏', casual: 'Thanks yaar! 😊', funny: 'Aww stop it, you’re making me blush 🙈' };
  if (/\b(good morning|gm)\b/.test(t)) return { polite: 'Good morning! Hope you have a wonderful day.', casual: 'Morning! ☀️', funny: 'Morning! Is it too early to say I need coffee? ☕' };
  if (/\b(good night|gn)\b/.test(t)) return { polite: 'Good night, sleep well. 🌙', casual: 'Night night 😴', funny: 'Going to sleep now. Don’t miss me too much 😜' };
  if (/\b(hi|hello|hey|hii+)\b/.test(t) && t.length < 25) return { polite: 'Hello! How are you doing?', casual: 'Hey! What’s up? 😊', funny: 'Hey you! Did you miss me or is it the WiFi? 😄' };
  if (/\?\s*$/.test(t)) return { polite: 'Yes, that works for me. Let me know the details.', casual: 'Yeah sure 👍', funny: 'Let me consult my magic 8-ball… signs point to yes 🎱' };
  return { polite: 'Thanks for letting me know. I’ll get back to you soon.', casual: 'Okay got it 👍', funny: 'Noted! Filing this under “important things” 📁😄' };
}

router.post('/smart-replies', async (req, res) => {
  if (limitedBy('sr', req.userId, 20)) return res.status(429).json({ error: 'Slow down a little — try again in a minute.' });
  const found = await loadMessage(req, res);
  if (!found) return;
  const { m } = found;
  const base = await chatAccess(req.userId, m.group ? { group: m.group } : { to: sid(m.from) === String(req.userId) ? m.to : m.from });
  const { lines } = base.error ? { lines: [] } : await chatLines(req.userId, base, 8);
  if (hasAI()) {
    try {
      const prompt = `You write chat replies for "Me". Suggest three replies to the LAST message, one per tone.
${DATA_RULE}

${fence(lines.length ? lines : [`Them: ${m.text.slice(0, 500)}`])}

Tones:
- polite: respectful and warm
- casual: relaxed, like texting a friend (Indian English is fine)
- funny: light humour, never mean or about someone's body, religion or caste

Each reply is one or two short sentences with at most one emoji. Reply to what was actually asked.
Answer ONLY with JSON: {"polite": "...", "casual": "...", "funny": "..."}`;
      const out = parseJSON(await askAI(prompt, { json: true, maxTokens: 400 }));
      const pick = (k) => (typeof out?.[k] === 'string' && out[k].trim() ? out[k].trim().slice(0, 300) : null);
      if (pick('polite') && pick('casual') && pick('funny')) return res.json({ replies: { polite: pick('polite'), casual: pick('casual'), funny: pick('funny') }, source: 'ai' });
    } catch (err) { console.error('smart replies failed:', err.message); }
  }
  res.json({ replies: quickReplies(m.text), source: 'builtin' });
});

const LANGS = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Urdu', 'Odia', 'Spanish', 'French', 'German', 'Arabic', 'Japanese', 'Korean', 'Chinese', 'Portuguese', 'Russian'];
router.get('/languages', (req, res) => res.json({ languages: LANGS, ai: hasAI() }));

router.post('/translate', async (req, res) => {
  if (limitedBy('tr', req.userId, 30)) return res.status(429).json({ error: 'Slow down a little — try again in a minute.' });
  const to = LANGS.find((l) => l.toLowerCase() === String(req.body.to || '').toLowerCase());
  if (!to) return res.status(400).json({ error: 'Pick a language from the list.' });
  if (!hasAI()) return res.status(503).json({ error: 'Translation needs the AI key. Ask the site owner to add GEMINI_API_KEY (it’s free).' });
  const found = await loadMessage(req, res);
  if (!found) return;
  try {
    const prompt = `Translate the chat message below into ${to}. Keep the tone, emojis, names and slang meaning. If it is already in ${to}, return it unchanged.
${DATA_RULE}

${fence([found.m.text.slice(0, 2000)])}

Answer ONLY with JSON: {"translation": "...", "from": "<language the message was written in>"}`;
    const out = parseJSON(await askAI(prompt, { json: true, maxTokens: 900 }));
    if (typeof out?.translation !== 'string' || !out.translation.trim()) throw new Error('empty');
    res.json({ translation: out.translation.trim().slice(0, 4000), from: String(out.from || '').slice(0, 30), to });
  } catch (err) {
    console.error('translate failed:', err.message);
    res.status(502).json({ error: 'The translator didn’t answer. Please try again.' });
  }
});

// "Catch me up": a short summary of the last N messages
function extractiveSummary(lines) {
  const who = new Map();
  for (const l of lines) { const n = l.split(':')[0]; who.set(n, (who.get(n) || 0) + 1); }
  const top = [...who.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n} (${c})`);
  const qs = lines.filter((l) => /\?\s*$/.test(l)).slice(-2).map((l) => l.slice(0, 120));
  const out = [`${lines.length} messages. Most active: ${top.join(', ')}.`];
  if (qs.length) out.push(`Open questions: ${qs.join(' · ')}`);
  out.push(`Latest: ${lines[lines.length - 1].slice(0, 140)}`);
  return out;
}

router.post('/summary', async (req, res) => {
  if (limitedBy('sum', req.userId, 6)) return res.status(429).json({ error: 'Slow down a little — try again in a minute.' });
  const t = await chatAccess(req.userId, { to: req.body.to, group: req.body.group });
  if (t.error) return res.status(404).json({ error: t.error });
  if (!(await chatReadable(req, res, t.group || t.to))) return;
  const limit = Math.min(200, Math.max(15, Math.round(Number(req.body.limit)) || 40));
  const { lines } = await chatLines(req.userId, t, limit);
  if (lines.length < 3) return res.json({ lines: ['Nothing much to catch up on yet.'], count: lines.length, source: 'builtin' });
  if (hasAI()) {
    try {
      const prompt = `Summarise this chat for the person who is called "Me", who missed it. Write exactly 5 short lines (fewer only if there is truly less to say).
Cover: what people talked about, any decisions or plans (with times/places if given), anything asked of "Me" or waiting for an answer, and the mood. Use names. Plain text, no markdown, each line under 140 characters. Messages marked [photo] / [voice message] can't be read: just mention them if important.
${DATA_RULE}

${fence(lines)}

Answer ONLY with JSON: {"lines": ["...", "..."]}`;
      const out = parseJSON(await askAI(prompt, { json: true, maxTokens: 600 }));
      const got = (out?.lines || []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 220)).slice(0, 6);
      if (got.length) return res.json({ lines: got, count: lines.length, source: 'ai' });
    } catch (err) { console.error('summary failed:', err.message); }
  }
  res.json({ lines: extractiveSummary(lines), count: lines.length, source: 'builtin' });
});

module.exports = router;
