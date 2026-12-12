const express = require('express');
const LIBRARY = require('../ai-library');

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

async function askAnthropic(prompt) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-haiku-5-5',
      max_tokens: 700,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!r.ok) throw new Error(`Anthropic ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  return d.content?.map((c) => c.text || '').join('') || '';
}

async function askGemini(prompt) {
  const model = process.env.AI_MODEL || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 1, maxOutputTokens: 700, responseMimeType: 'application/json' },
    }),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  return d.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
}

router.get('/status', (req, res) => {
  res.json({ ai: !!(process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY) });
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

  const hasAI = process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY;
  if (hasAI) {
    try {
      const prompt = buildPrompt({ category, recipient, topic, language, context });
      const text = process.env.ANTHROPIC_API_KEY ? await askAnthropic(prompt) : await askGemini(prompt);
      const suggestions = parseList(text);
      if (suggestions) return res.json({ suggestions, source: 'ai' });
    } catch (err) {
      console.error('AI suggest failed:', err.message);
    }
  }
  res.json({ suggestions: builtin(category, recipient), source: 'builtin' });
});

module.exports = router;
