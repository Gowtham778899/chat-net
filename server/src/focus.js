// Focus mode helpers: auto-reply to people who are not on the "allowed" list
const User = require('./models/User');
const Message = require('./models/Message');
const { isConnected } = require('./presence');
const { forUser } = require('./chat');

const DEFAULT_REPLY = 'I’m in focus mode right now, so I’ll reply a little later. 🙏';

const isAllowed = (user, otherId) => (user.focus?.allowed || []).map(String).includes(String(otherId));

// Call after a 1-to-1 message is saved. Sends ONE auto-reply per person per focus session.
async function maybeAutoReply(io, message) {
  try {
    if (message.group || message.auto || !message.to || ['call', 'system'].includes(message.type)) return;
    const rcpt = await User.findById(message.to).select('focus');
    if (!rcpt || !User.focusOn(rcpt) || isAllowed(rcpt, message.from)) return;
    // claim it atomically so two quick messages don't get two replies
    const claimed = await User.updateOne({ _id: rcpt._id, 'focus.replied': { $ne: message.from } }, { $addToSet: { 'focus.replied': message.from } });
    if (!claimed.modifiedCount && !claimed.nModified) return;
    const reply = await Message.create({
      from: rcpt._id, to: message.from, type: 'text', auto: true,
      text: (rcpt.focus.reply || '').trim() || DEFAULT_REPLY,
      status: isConnected(message.from) ? 'delivered' : 'sent',
    });
    io.to(String(message.from)).emit('message:new', forUser(reply, message.from));
    io.to(String(rcpt._id)).emit('message:new', forUser(reply, rcpt._id));
  } catch (err) {
    console.error('focus auto-reply:', err.message);
  }
}

// Is this caller blocked by the other person's focus mode? Returns the end time or null.
async function focusBlocksCall(calleeId, callerId) {
  const u = await User.findById(calleeId).select('focus');
  return u && User.focusOn(u) && !isAllowed(u, callerId) ? u.focus.until : null;
}

module.exports = { maybeAutoReply, focusBlocksCall, DEFAULT_REPLY };
