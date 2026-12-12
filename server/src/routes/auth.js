const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { OAuth2Client } = require('google-auth-library');
const { signToken, requireAuth } = require('../middleware/auth');
const { createCaptcha, checkCaptcha } = require('../captcha');
const crypto = require('crypto');
const { generateAuthenticationOptions, verifyAuthenticationResponse } = require('@simplewebauthn/server');
const Passkey = require('../models/Passkey');
const { rpFor } = require('../webauthn');
const { emailReady } = require('../mailer');
const { startOtp, resendOtp, verifyOtp, maskEmail } = require('../otp');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

// Step 1 of sign up: check the details, then email a 6-digit code
router.post('/register', async (req, res) => {
  try {
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });

    const name = (req.body.name || '').trim();
    const username = (req.body.username || '').trim().toLowerCase();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!name) return res.status(400).json({ error: 'Please enter your name' });
    if (!/^[a-z0-9_.]{3,20}$/.test(username))
      return res.status(400).json({ error: 'Username must be 3-20 characters: letters, numbers, _ or .' });
    if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'Please enter a valid email address' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

    if (await User.exists({ username })) return res.status(409).json({ error: 'That username is already taken' });
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists. Try logging in or "Forgot password".' });

    const passwordHash = await bcrypt.hash(password, 10);

    // Email not set up on the server yet → create the account straight away
    if (!emailReady()) {
      const user = await User.create({ name, username, email, passwordHash });
      return res.status(201).json({ token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf() });
    }

    const otp = await startOtp({ purpose: 'signup', email, payload: { name, username, email, passwordHash } });
    res.json({ otpRequired: true, otpId: otp._id, email: maskEmail(email) });
  } catch (err) {
    console.error('register:', err.message);
    res.status(500).json({ error: err.message?.includes('Brevo') || err.message?.includes('mail') ? 'Could not send the email code. Please try again in a minute.' : 'Could not create account' });
  }
});

// Step 2 of sign up: check the code and create the account
router.post('/register/verify', async (req, res) => {
  try {
    const { otp, error, status } = await verifyOtp(req.body.otpId, req.body.code, 'signup');
    if (error) return res.status(status).json({ error });
    const p = otp.payload || {};
    if (await User.exists({ username: p.username })) return res.status(409).json({ error: 'That username was just taken. Please pick another one.' });
    if (await User.exists({ email: p.email })) return res.status(409).json({ error: 'An account with this email already exists.' });
    const user = await User.create({ name: p.name, username: p.username, email: p.email, passwordHash: p.passwordHash, emailVerified: true });
    res.status(201).json({ token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf() });
  } catch (err) {
    console.error('register/verify:', err.message);
    res.status(500).json({ error: 'Could not create account' });
  }
});

// Send the code again (sign up or reset)
router.post('/otp/resend', async (req, res) => {
  try {
    const r = await resendOtp(req.body.otpId);
    if (r.error) return res.status(r.status).json({ error: r.error });
    res.json({ ok: true });
  } catch (err) {
    console.error('otp/resend:', err.message);
    res.status(500).json({ error: 'Could not send the code. Please try again.' });
  }
});

// Forgot password, step 1: email a code to the account's address
router.post('/forgot', async (req, res) => {
  try {
    if (!emailReady()) return res.status(503).json({ error: 'Password reset by email is not set up yet.' });
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });

    const id = (req.body.identifier || '').trim().toLowerCase();
    if (!id) return res.status(400).json({ error: 'Enter your username or email' });
    const user = await User.findOne(id.includes('@') ? { email: id } : { username: id });

    // Same answer whether or not the account exists, so nobody can test which accounts are real
    const email = user?.email || null;
    const otp = await startOtp({ purpose: 'reset', email, payload: { userId: user?._id?.toString() || null } });
    res.json({
      otpId: otp._id,
      message: 'If that account has an email address, we sent a 6-digit code to it.',
      email: email ? maskEmail(email) : null,
    });
  } catch (err) {
    console.error('forgot:', err.message);
    res.status(500).json({ error: 'Could not send the code. Please try again in a minute.' });
  }
});

// Forgot password, step 2: check the code, save the new password, log in
router.post('/forgot/verify', async (req, res) => {
  try {
    const password = req.body.password || '';
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const { otp, error, status } = await verifyOtp(req.body.otpId, req.body.code, 'reset');
    if (error) return res.status(status).json({ error });
    const user = otp.payload?.userId ? await User.findById(otp.payload.userId) : null;
    if (!user) return res.status(400).json({ error: 'Wrong code.' });
    user.passwordHash = await bcrypt.hash(password, 10);
    user.emailVerified = true;
    await user.save();
    res.json({ token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf() });
  } catch (err) {
    console.error('forgot/verify:', err.message);
    res.status(500).json({ error: 'Could not reset the password' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });

    const username = (req.body.username || '').trim().toLowerCase();
    const user = await User.findOne(username.includes('@') ? { email: username } : { username });
    if (user && !user.passwordHash)
      return res.status(401).json({ error: 'This account uses Google sign-in. Tap "Continue with Google".' });
    if (!user || !(await bcrypt.compare(req.body.password || '', user.passwordHash)))
      return res.status(401).json({ error: 'Wrong username or password' });
    if (user.banned) return res.status(403).json({ error: `This account has been banned${user.bannedReason ? `: ${user.bannedReason}` : '.'}`, banned: true });
    User.updateOne({ _id: user._id }, { lastLoginAt: new Date(), lastIp: req.ip }).catch(() => {});
    res.json({ token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not log in' });
  }
});

// ---------- Log in with Face ID / passkey ----------
const loginChallenges = new Map(); // id -> { challenge, expires }
const passkeyHits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of loginChallenges) if (v.expires < now) loginChallenges.delete(k); }, 60000).unref();

router.post('/passkey/options', async (req, res) => {
  const now = Date.now();
  const hits = (passkeyHits.get(req.ip) || []).filter((t) => now - t < 60000);
  hits.push(now);
  passkeyHits.set(req.ip, hits);
  if (hits.length > 20) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
  const { rpID } = rpFor(req);
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: [] });
  const challengeId = crypto.randomBytes(16).toString('hex');
  loginChallenges.set(challengeId, { challenge: options.challenge, expires: now + 5 * 60 * 1000 });
  res.json({ options, challengeId });
});

router.post('/passkey/verify', async (req, res) => {
  try {
    const c = loginChallenges.get(String(req.body.challengeId || ''));
    loginChallenges.delete(String(req.body.challengeId || ''));
    if (!c || c.expires < Date.now()) return res.status(400).json({ error: 'That took too long. Please try again.' });
    const response = req.body.response || {};
    const pk = await Passkey.findOne({ credentialId: String(response.id || '') });
    if (!pk) return res.status(401).json({ error: 'This Face ID / passkey isn’t linked to a Chat Net account. Log in with your password, then add it in Profile → Security.' });
    const { rpID, origin } = rpFor(req);
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge: c.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: pk.credentialId, publicKey: Buffer.from(pk.publicKey, 'base64url'), counter: pk.counter, transports: pk.transports },
    });
    if (!v.verified) return res.status(401).json({ error: 'Face ID check failed.' });
    pk.counter = v.authenticationInfo.newCounter;
    pk.lastUsedAt = new Date();
    await pk.save();
    const user = await User.findById(pk.user);
    if (!user) return res.status(401).json({ error: 'Account not found.' });
    if (user.banned) return res.status(403).json({ error: `This account has been banned${user.bannedReason ? `: ${user.bannedReason}` : '.'}`, banned: true });
    User.updateOne({ _id: user._id }, { lastLoginAt: new Date(), lastIp: req.ip }).catch(() => {});
    res.json({ token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf() });
  } catch (err) {
    console.error('passkey login:', err.message);
    res.status(401).json({ error: 'Face ID check failed. Please try again.' });
  }
});

// Tells the app whether Google sign-in is switched on
router.get('/config', (req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID || null, emailOtp: emailReady() }));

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
    if (user.banned) return res.status(403).json({ error: `This account has been banned${user.bannedReason ? `: ${user.bannedReason}` : '.'}`, banned: true });
    user.lastLoginAt = new Date();
    user.lastIp = req.ip;
    if (payload.picture) user.avatarUrl = payload.picture;
    user.emailVerified = true;
    await user.save();
    res.json({ token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf(), isNew: user.createdAt?.getTime() > Date.now() - 10000 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not sign in with Google' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(401).json({ error: 'Account not found' });
  res.json({ user: user.toSelf() });
});

module.exports = router;
