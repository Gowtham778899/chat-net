const StudyTask = require('./models/StudyTask');
// Background jobs: send scheduled messages, end finished live locations.
// Runs inside the web server. (On Render's free plan the server sleeps when nobody uses it,
// so a message due while it sleeps goes out as soon as it wakes up.)
const Message = require('./models/Message');
const User = require('./models/User');
const ScheduledMessage = require('./models/ScheduledMessage');
const { resolveTarget, forUser, groupRoom } = require('./chat');
const { isConnected } = require('./presence');
const { scanMessage } = require('./admin/moderation');
const { maybeAutoReply } = require('./focus');
const { endLocation } = require('./liveLocation');

const TICK_MS = 20 * 1000;

// Send one scheduled message now. Marks it sent or failed (never throws).
async function deliver(io, job) {
  const fail = async (error) => {
    job.status = 'failed'; job.error = error; await job.save();
    io.to(String(job.from)).emit('scheduled:failed', { _id: String(job._id), error, text: job.text.slice(0, 80), to: job.to && String(job.to), group: job.group && String(job.group) });
  };
  try {
    const self = await User.findById(job.from).select('banned mutedUntil').lean();
    if (!self || self.banned) return fail('Your account can’t send messages.');
    if (self.mutedUntil && self.mutedUntil > new Date()) return fail('You were muted when this message was due.');
    const t = await resolveTarget(job.from, { to: job.to, group: job.group });
    if (t.error) return fail(t.error);
    const message = await Message.create({
      from: job.from, ...(t.group ? { group: t.group } : { to: t.to }), type: 'text', text: job.text,
      status: t.group || isConnected(t.to) ? 'delivered' : 'sent',
    });
    const room = t.group ? [groupRoom(t.group)] : [t.to, String(job.from)];
    room.reduce((x, r) => x.to(r), io).emit('message:new', forUser(message, job.from));
    job.status = 'sent'; job.sentAt = new Date(); await job.save();
    io.to(String(job.from)).emit('scheduled:sent', { _id: String(job._id) });
    scanMessage(io, message);
    if (!t.group) maybeAutoReply(io, message);
  } catch (err) {
    console.error('scheduled send:', err.message);
    try { await fail('Could not send this message.'); } catch {}
  }
}

async function tick(io) {
  const now = new Date();
  // a job stuck in "sending" (server restarted) goes back in the queue
  await ScheduledMessage.updateMany({ status: 'sending', updatedAt: { $lt: new Date(now - 5 * 60000) } }, { status: 'pending' });
  for (let i = 0; i < 50; i++) {
    const job = await ScheduledMessage.findOneAndUpdate({ status: 'pending', sendAt: { $lte: now } }, { status: 'sending' }, { sort: { sendAt: 1 }, new: true });
    if (!job) break;
    await deliver(io, job);
  }
  // live locations whose time is up
  const over = await Message.find({ type: 'location', 'location.ended': false, 'location.expiresAt': { $lte: now } }).limit(50);
  for (const m of over) await endLocation(io, m);
  // homework / exam reminders
  for (let i = 0; i < 50; i++) {
    const t = await StudyTask.findOneAndUpdate({ remindAt: { $lte: now }, reminded: false, done: false }, { reminded: true }, { sort: { remindAt: 1 }, new: true });
    if (!t) break;
    io.to(String(t.owner)).emit('study:reminder', { _id: String(t._id), title: t.title, subject: t.subject, kind: t.kind, due: t.due });
  }
}

let timer = null;
function start(io) {
  if (timer) return;
  timer = setInterval(() => tick(io).catch((err) => console.error('scheduler:', err.message)), TICK_MS);
  tick(io).catch((err) => console.error('scheduler:', err.message)); // catch up right after (re)start
}
const stop = () => { clearInterval(timer); timer = null; };

module.exports = { start, stop, tick, deliver };
