// Chat Net Premium: plans, what free vs premium users get, and daily counters.
const PLANS = {
  monthly: { days: 30, price: 9, label: '₹9 / month' },
  yearly: { days: 365, price: 99, label: '₹99 / year' },
};

// Per-day limits (and size limits). Premium numbers are "fair use" caps so the AI bill stays safe.
const LIMITS = {
  free: { studyAI: 5, quizzes: 1, transcripts: 0, tasks: 10, voiceSeconds: 300, fileMB: 0, hostRooms: false, export: false, themes: false },
  premium: { studyAI: 200, quizzes: 30, transcripts: 30, tasks: 500, voiceSeconds: 1800, fileMB: 25, hostRooms: true, export: true, themes: true },
};

const THEMES = ['default', 'aurora', 'ocean', 'forest', 'sunset', 'midnight'];

const isPremium = (u) => !!(u?.premium?.until && new Date(u.premium.until) > new Date());
const limitsOf = (u) => LIMITS[isPremium(u) ? 'premium' : 'free'];
// Days run on India time so the counter resets at midnight for our users
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

const NAMES = { studyAI: 'Study Buddy questions', quizzes: 'quiz / flashcard sets', transcripts: 'transcripts' };

// Error the client turns into an "Upgrade to Premium" sheet
function upgradeError(res, message, feature) {
  return res.status(402).json({ error: message, upgrade: true, feature });
}

// Count one use of a daily feature. Returns { ok, left } or sends a 402 and returns null.
async function useQuota(User, user, kind, res) {
  const limit = limitsOf(user)[kind];
  const day = today();
  const used = user.usage?.day === day ? user.usage[kind] || 0 : 0;
  if (used >= limit) {
    if (!limit) { upgradeError(res, `${NAMES[kind][0].toUpperCase()}${NAMES[kind].slice(1)} are a Premium feature.`, kind); return null; }
    if (isPremium(user)) { res.status(429).json({ error: `You've used today's ${limit} ${NAMES[kind]}. More tomorrow!` }); return null; }
    upgradeError(res, `Free accounts get ${limit} ${NAMES[kind]} a day. Upgrade to Premium for more.`, kind);
    return null;
  }
  const update = user.usage?.day === day
    ? { $inc: { [`usage.${kind}`]: 1 } }
    : { $set: { usage: { day, studyAI: 0, quizzes: 0, transcripts: 0, [kind]: 1 } } };
  await User.updateOne({ _id: user._id }, update);
  return { ok: true, left: limit - used - 1, limit };
}
// Give a use back (e.g. the AI failed)
const refundQuota = (User, user, kind) => User.updateOne({ _id: user._id, 'usage.day': today(), [`usage.${kind}`]: { $gt: 0 } }, { $inc: { [`usage.${kind}`]: -1 } }).catch(() => {});

function usageOf(user) {
  const day = today();
  const l = limitsOf(user);
  const used = (k) => (user.usage?.day === day ? user.usage[k] || 0 : 0);
  return Object.fromEntries(['studyAI', 'quizzes', 'transcripts'].map((k) => [k, { used: used(k), limit: l[k] }]));
}

module.exports = { PLANS, LIMITS, THEMES, isPremium, limitsOf, useQuota, refundQuota, usageOf, upgradeError, today };
