const User = require('./models/User');

// Blocking: neither side can message or call when one has blocked the other.
// Returns an error message, or null when allowed.
async function blockedBetween(me, other) {
  const [a, b] = await Promise.all([
    User.exists({ _id: me, blocked: other }),
    User.exists({ _id: other, blocked: me }),
  ]);
  if (a) return 'You blocked this person. Unblock them to send messages or call.';
  if (b) return "You can't message or call this person.";
  return null;
}

module.exports = { blockedBetween };
