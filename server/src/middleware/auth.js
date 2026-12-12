const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// tv = token version: an admin can bump it to log the user out everywhere
function signToken(userId, tokenVersion = 0) {
  return jwt.sign({ id: userId.toString(), tv: tokenVersion }, JWT_SECRET, { expiresIn: '30d' });
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

// Checks the token AND that the account isn't banned / logged out by an admin
async function checkUser(payload) {
  const User = require('../models/User');
  const user = await User.findById(payload.id).select('banned bannedReason tokenVersion').lean();
  if (!user) return { error: 'Account not found', status: 401 };
  if (user.banned) return { error: `Your account has been banned${user.bannedReason ? `: ${user.bannedReason}` : '.'}`, status: 403, banned: true };
  if ((user.tokenVersion || 0) !== (payload.tv || 0)) return { error: 'You were logged out. Please log in again.', status: 401 };
  return { ok: true };
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ error: 'Session expired, please log in again' });
  }
  try {
    const r = await checkUser(payload);
    if (!r.ok) return res.status(r.status).json({ error: r.error, banned: r.banned });
    req.userId = payload.id;
    next();
  } catch (err) {
    console.error('auth check:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
}

module.exports = { signToken, verifyToken, requireAuth, checkUser };
