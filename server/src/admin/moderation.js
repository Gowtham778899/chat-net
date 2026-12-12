const Flag = require('../models/Flag');
const User = require('../models/User');

/*
  Automatic safety checks on every text message.
  It only RAISES FLAGS for a human admin to review (with a live pop-up on the admin site).
  The one automatic action: someone flooding messages gets muted for 10 minutes.
  Word lists are simple patterns — they will miss things and sometimes flag jokes,
  which is why a person always makes the final decision.
*/

const RULES = [
  // Terrorism / extremism
  { kind: 'terror', severity: 'high', reason: 'Talks about making or using explosives',
    re: /\b(make|making|build|building|plant|planting|assemble|detonat\w*|blast|set off)\b[^.!?\n]{0,40}\b(bombs?|explosives?|ieds?|grenades?|rdx|tnt|pipe ?bombs?|suicide vests?)\b|\b(bombs?|explosives?|ieds?|rdx)\b[^.!?\n]{0,40}\b(recipe|how to|tutorial|instructions?|materials?)\b/i },
  { kind: 'terror', severity: 'high', reason: 'Plans an attack on people or a place',
    re: /\b(attack|blow up|blast|bomb|shoot up|massacre|set fire to)\b[^.!?\n]{0,30}\b(school|college|temple|mosque|church|market|station|airport|crowd|mall|hospital|parliament|metro|people)\b/i },
  { kind: 'terror', severity: 'medium', reason: 'Mentions a terrorist group or joining one',
    re: /\b(isis|isil|daesh|al[\s-]?qaeda|lashkar|jaish|taliban|boko haram|hamas|hezbollah)\b[^.!?\n]{0,40}\b(join|recruit|support|fight for|pledge|training|camp|funds?)\b|\b(join|recruit\w*|pledge)\b[^.!?\n]{0,40}\b(isis|isil|daesh|al[\s-]?qaeda|lashkar|jaish|jihad)\b/i },
  // Violence / threats
  { kind: 'violence', severity: 'high', reason: 'Threatens to kill or hurt someone',
    re: /\b(i('|’)?ll|i will|i'm gonna|im gonna|i am going to|gonna|will)\s+(kill|murder|shoot|stab|burn|kidnap|hurt|beat up|finish)\s+(you|u|ur family|your family|him|her|them|everyone)\b/i },
  { kind: 'violence', severity: 'medium', reason: 'Talks about guns or weapons for harm',
    re: /\b(buy|get|bring|arrange)\b[^.!?\n]{0,25}\b(gun|pistol|revolver|rifle|ak-?47|bullets|katta)\b[^.!?\n]{0,30}\b(kill|shoot|attack|revenge)?/i },
  // Scams / fraud
  { kind: 'scam', severity: 'high', reason: 'Asks for an OTP, PIN, CVV or password',
    re: /\b(send|share|tell|give|forward)\b[^.!?\n]{0,25}\b(otp|upi ?pin|atm pin|pin number|cvv|card number|net ?banking password|password)\b|\b(otp|upi pin|cvv)\b[^.!?\n]{0,20}\b(send|share|tell)\b/i },
  { kind: 'scam', severity: 'medium', reason: 'Prize, lottery or money-doubling offer',
    re: /\b(you (have )?won|lottery|kbc|lucky draw|prize money|double your money|guaranteed returns?|crypto (giveaway|doubl\w+)|investment plan)\b[^\n]{0,60}\b(claim|pay|fee|deposit|send|click|register|upi)\b/i },
  { kind: 'scam', severity: 'low', reason: 'Shortened or suspicious link',
    re: /\b(bit\.ly|tinyurl\.com|t\.co|cutt\.ly|rb\.gy|is\.gd|grabify|iplogger)\/\S+/i },
  // Abuse / adult
  { kind: 'abuse', severity: 'low', reason: 'Strong abusive language',
    re: /\b(f+u+c+k+\s*(you|u|off)|motherf\w*|b+i+t+c+h|bastard|whore|slut|madarchod|behenchod|bhenchod|chutiya|randi|lanja|dengey|puku)\b/i },
  { kind: 'adult', severity: 'low', reason: 'Sexual content or request',
    re: /\b(send (me )?nudes?|nude pics?|sex chat|sexting|porn|onlyfans)\b/i },
];

// ---- spam detection (in memory, per user) ----
const recent = new Map(); // userId -> [{ t, text, links }]
const WINDOW = 2 * 60 * 1000;
const lastFlag = new Map(); // `${user}:${kind}` -> time, avoid repeated flags

function spamCheck(userId, text) {
  const now = Date.now();
  const list = (recent.get(userId) || []).filter((m) => now - m.t < WINDOW);
  const links = (text.match(/https?:\/\/|www\./gi) || []).length;
  list.push({ t: now, text: text.toLowerCase().trim(), links });
  recent.set(userId, list);

  const last20s = list.filter((m) => now - m.t < 20000).length;
  const same = list.filter((m) => m.text && m.text === list[list.length - 1].text).length;
  const linkCount = list.reduce((a, m) => a + m.links, 0);
  if (last20s > 15) return { reason: `Sent ${last20s} messages in 20 seconds (flooding)`, mute: true, severity: 'high' };
  if (same >= 5) return { reason: `Sent the same message ${same} times in 2 minutes`, mute: false, severity: 'medium' };
  if (linkCount >= 6) return { reason: `Sent ${linkCount} links in 2 minutes`, mute: false, severity: 'medium' };
  return null;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of recent) if (!v.some((m) => now - m.t < WINDOW)) recent.delete(k);
  for (const [k, t] of lastFlag) if (now - t > 30 * 60 * 1000) lastFlag.delete(k);
}, 5 * 60 * 1000).unref();

function analyse(text) {
  const hits = [];
  for (const r of RULES) if (r.re.test(text)) hits.push(r);
  return hits;
}

// Called after a message is saved. Never blocks sending.
async function scanMessage(io, message) {
  try {
    if (message.type !== 'text' || !message.text) return;
    const userId = String(message.from);
    const found = analyse(message.text).map((r) => ({ kind: r.kind, severity: r.severity, reason: r.reason }));
    const spam = spamCheck(userId, message.text);
    if (spam) {
      found.push({ kind: 'spam', severity: spam.severity, reason: spam.reason });
      if (spam.mute) {
        const until = new Date(Date.now() + 10 * 60 * 1000);
        await User.updateOne({ _id: userId }, { mutedUntil: until });
        io.to(userId).emit('account:muted', { until, reason: 'You sent too many messages too fast.' });
      }
    }
    for (const f of found) {
      const key = `${userId}:${f.kind}`;
      if (f.severity !== 'high' && lastFlag.has(key) && Date.now() - lastFlag.get(key) < 10 * 60 * 1000) continue;
      lastFlag.set(key, Date.now());
      const flag = await Flag.create({
        user: userId, to: message.to, group: message.group, message: message._id, kind: f.kind, severity: f.severity,
        reason: f.reason, snippet: message.text.slice(0, 300),
      });
      const user = await User.findById(userId).select('name username avatarColor avatarUrl').lean();
      io.of('/admin').to('admins').emit('flag:new', { ...flag.toObject(), user });
    }
  } catch (err) {
    console.error('moderation:', err.message);
  }
}

module.exports = { scanMessage, analyse, spamCheck };
