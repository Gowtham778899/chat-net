const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { OAuth2Client } = require('google-auth-library');
const { signToken, requireAuth } = require('../middleware/auth');
const { createCaptcha, checkCaptcha } = require('../captcha');

// Google sign-in: set GOOGLE_CLIENT_ID in server/.env and on Render (see README)
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const googleClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null;

// Make a free username from an email or name, e.g. "priya.s" → "priya.s", "priya.s2"
async function freeUsername(base) {
  let root = (base || 'user').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 16);
  if (root.length < 3) root = (root + 'user').slice(0, 16);
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? root : `${root}${i + 1}`.slice(0, 20);
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  return `${root.slice(0, 12)}${Date.now().toString(36).slice(-6)}`;
}

const router = express.Router();

// New captcha image for the log in / sign up form
router.get('/captcha', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(createCaptcha());
});

router.post('/register', async (req, res) => {
  try {
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });

    const name = (req.body.name || '').trim();
    const username = (req.body.username || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!name) return res.status(400).json({ error: 'Please enter your name' });
    if (!/^[a-z0-9_.]{3,20}$/.test(username))
      return res
        .status(400)
        .json({ error: 'Username must be 3-20 characters: letters, numbers, _ or .' });
    if (password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });

    if (await User.exists({ username }))
      return res.status(409).json({ error: 'That username is already taken' });

    const user = await User.create({
      name,
      username,
      passwordHash: await bcrypt.hash(password, 10),
    });
    res.status(201).json({ token: signToken(user._id), user: user.toPublic() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create account' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });

    const username = (req.body.username || '').trim().toLowerCase();
    const user = await User.findOne({ username });
    if (user && !user.passwordHash)
      return res.status(401).json({ error: 'This account uses Google sign-in. Tap "Continue with Google".' });
    if (!user || !(await bcrypt.compare(req.body.password || '', user.passwordHash)))
      return res.status(401).json({ error: 'Wrong username or password' });
    res.json({ token: signToken(user._id), user: user.toPublic() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not log in' });
  }
});

// Tells the app whether Google sign-in is switched on
router.get('/config', (req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID || null }));

// Sign in (or sign up) with Google. The browser sends the ID token Google gave it;
// we check it with Google's keys so nobody can fake it.
router.post('/google', async (req, res) => {
  if (!googleClient) return res.status(503).json({ error: 'Google sign-in is not set up on the server yet.' });
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: req.body.credential || '', audience: GOOGLE_CLIENT_ID });
    payload = ticket.getPayload();
  } catch (err) {
    console.error('Google token check failed:', err.message);
    return res.status(401).json({ error: 'Google sign-in failed. Please try again.' });
  }
  if (!payload?.sub || !payload.email_verified) return res.status(401).json({ error: 'Your Google email is not verified.' });

  try {
    let user = await User.findOne({ googleId: payload.sub });
    if (!user && payload.email) {
      // Same email used before with Google? Link it.
      user = await User.findOne({ email: payload.email.toLowerCase(), googleId: { $exists: false } });
      if (user) user.googleId = payload.sub;
    }
    if (!user) {
      user = new User({
        name: (payload.name || payload.email.split('@')[0]).slice(0, 40),
        username: await freeUsername(payload.email.split('@')[0]),
        googleId: payload.sub,
        email: payload.email.toLowerCase(),
      });
    }
    if (payload.picture) user.avatarUrl = payload.picture;
    await user.save();
    res.json({ token: signToken(user._id), user: user.toPublic(), isNew: user.createdAt?.getTime() > Date.now() - 10000 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not sign in with Google' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(401).json({ error: 'Account not found' });
  res.json({ user: user.toPublic() });
});

module.exports = router;
