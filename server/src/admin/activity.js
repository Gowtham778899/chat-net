const Activity = require('../models/Activity');

// Counts how long each user is online (app open and visible) per day. India time days.
const since = new Map(); // userId -> start time (ms)

const dayKey = (ms = Date.now()) => new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

async function add(userId, seconds, newSession) {
  if (seconds < 1 && !newSession) return;
  await Activity.updateOne(
    { user: userId, day: dayKey() },
    { $inc: { seconds: Math.round(seconds), sessions: newSession ? 1 : 0 } },
    { upsert: true }
  ).catch((e) => console.error('activity:', e.message));
}

function wentOnline(userId) {
  userId = String(userId);
  if (since.has(userId)) return;
  since.set(userId, Date.now());
  add(userId, 0, true);
}

function wentOffline(userId) {
  userId = String(userId);
  const start = since.get(userId);
  if (!start) return;
  since.delete(userId);
  add(userId, (Date.now() - start) / 1000, false);
}

// Save time for people who stay online for hours (and survive restarts)
setInterval(() => {
  const now = Date.now();
  for (const [userId, start] of since) {
    add(userId, (now - start) / 1000, false);
    since.set(userId, now);
  }
}, 5 * 60 * 1000).unref();

module.exports = { wentOnline, wentOffline, dayKey, onlineNow: () => since.size };
