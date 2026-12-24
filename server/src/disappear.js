// Disappearing messages: each chat can have a timer (24 hours, 7 days or 90 days).
// New messages in that chat get `expiresAt`; a sweeper deletes them (and their
// photos, voice notes and files) once the time is up. Clients also hide expired
// messages right away, so it doesn't matter if the server was asleep.
//
// The timer is a ChatSetting shared by both people (or the whole group).
const ChatSetting = require('./models/ChatSetting');

const TIMERS = [0, 86400, 7 * 86400, 90 * 86400];
const cache = new Map(); // key -> { s, at }
const sidOf = (x) => (x == null ? '' : String(x._id || x));

const keyFor = ({ from, to, group }) => (group ? `g:${sidOf(group)}` : `dm:${[sidOf(from), sidOf(to)].sort().join(':')}`);

async function secondsFor(key) {
  const c = cache.get(key);
  if (c && Date.now() - c.at < 60000) return c.s;
  const doc = await ChatSetting.findOne({ key }).select('disappearSeconds').lean();
  const s = doc?.disappearSeconds || 0;
  cache.set(key, { s, at: Date.now() });
  return s;
}

async function setSeconds(key, s, by) {
  await ChatSetting.updateOne({ key }, { $set: { disappearSeconds: s, by } }, { upsert: true });
  cache.set(key, { s, at: Date.now() });
}

// Hide messages whose time is up (until the sweeper deletes them)
const notExpired = () => ({ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] });

const label = (s) => ({ 86400: '24 hours', 604800: '7 days', 7776000: '90 days' })[s] || 'off';

// ---------- Sweeper ----------
const keyFromUrl = (url, kind) => (new RegExp(`^/api/media/${kind}/([a-f0-9]+)$`).exec(url || '') || [])[1];

async function sweep() {
  const Message = require('./models/Message');
  const Photo = require('./models/Photo');
  const VoiceNote = require('./models/VoiceNote');
  const StoredFile = require('./models/StoredFile');
  const FileChunk = require('./models/FileChunk');
  for (let round = 0; round < 10; round++) {
    const batch = await Message.find({ expiresAt: { $lte: new Date() } }).select('imageUrl audioUrl file viewOnce').limit(300).lean();
    if (!batch.length) return;
    const ids = batch.map((m) => m._id);
    // Delete media only if no other (forwarded) message still uses it
    const stillUsed = async (field, value) => !!(await Message.exists({ [field]: value, _id: { $nin: ids } }));
    for (const m of batch) {
      const photo = keyFromUrl(m.imageUrl, 'photo');
      if (photo && !(await stillUsed('imageUrl', m.imageUrl))) await Photo.deleteOne({ key: photo });
      if (m.viewOnce?.key) await Photo.deleteOne({ key: m.viewOnce.key });
      const voice = keyFromUrl(m.audioUrl, 'voice');
      if (voice && !(await stillUsed('audioUrl', m.audioUrl))) await VoiceNote.deleteOne({ key: voice });
      if (m.file?.key && !(await stillUsed('file.key', m.file.key))) {
        await StoredFile.deleteOne({ key: m.file.key });
        await FileChunk.deleteMany({ key: m.file.key });
      }
    }
    await Message.deleteMany({ _id: { $in: ids } });
  }
}

function startSweeper() {
  const run = () => sweep().catch((e) => console.error('disappearing messages:', e.message));
  setTimeout(run, 15000);                 // soon after start-up (Render may have slept)
  setInterval(run, 60000).unref();        // then every minute
}

module.exports = { TIMERS, keyFor, secondsFor, setSeconds, notExpired, label, startSweeper, sweep };
