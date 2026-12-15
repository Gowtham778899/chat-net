// Secret chats: a chat can be locked with a PIN. While locked, its messages can't be loaded
// from the server unless the app shows a short-lived "unlock" token (sent in the x-chatlock header).
const jwt = require('jsonwebtoken');
const User = require('./models/User');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const UNLOCK_MINUTES = 30;

const signUnlock = (userId) => jwt.sign({ u: String(userId) }, SECRET, { expiresIn: `${UNLOCK_MINUTES}m`, audience: 'chatlock' });
function validUnlock(token, userId) {
  try { return jwt.verify(String(token || ''), SECRET, { audience: 'chatlock' }).u === String(userId); } catch { return false; }
}

async function lockedChatIds(userId) {
  const u = await User.findById(userId).select('chatLock.chats').lean();
  return (u?.chatLock?.chats || []).map(String);
}

// True when I may read this chat (not locked, or I have a valid unlock token).
// Otherwise it answers 423 itself and returns false.
async function chatReadable(req, res, chatId) {
  const locked = await lockedChatIds(req.userId);
  if (!locked.includes(String(chatId))) return true;
  if (validUnlock(req.headers['x-chatlock'], req.userId)) return true;
  res.status(423).json({ error: 'This chat is locked. Enter your PIN to open it.', locked: true });
  return false;
}

module.exports = { signUnlock, validUnlock, lockedChatIds, chatReadable, UNLOCK_MINUTES };
