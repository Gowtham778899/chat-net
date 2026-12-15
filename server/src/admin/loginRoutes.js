const express = require('express');
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin');
const { emailReady } = require('../mailer');
const { startOtp, resendOtp, verifyOtp, maskEmail } = require('../otp');
const { checkCaptcha } = require('../captcha');
const { signTicket, readTicket, signAdmin, requireAdmin, audit } = require('./auth');
const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const AdminPasskey = require('../models/AdminPasskey');
const { rpFor, deviceNameFrom } = require('../webauthn');

/*
  Admin login — either:
    A. email + password (+ captcha) → 6-digit code sent to the admin's email
       (locks for 15 min after 5 wrong passwords), or
    B. Face ID / fingerprint (a passkey the admin added in Account → Face ID).
       A passkey is tied to this website and this device, and needs the face/finger,
       so it is as strong as password + email code together.
  Then a 2-hour admin session. Every step is written to the audit log.
*/

const router = express.Router();
const MAX_FAILS = 5;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // keeps timing the same for unknown emails
const LOCK_MIN = 15;

// Per-IP limit on login attempts (in memory)
const ipHits = new Map();
function ipLimited(ip) {
  const now = Date.now();
  const list = (ipHits.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  list.push(now);
  ipHits.set(ip, list);
  return list.length > 20;
}

const fail = (res, status, error) => res.status(status).json({ error });

// Step 1
router.post('/login', async (req, res) => {
  try {
    if (ipLimited(req.ip)) return fail(res, 429, 'Too many attempts from this network. Try again in 15 minutes.');
    const captchaError = checkCaptcha(req.body.captchaId, req.body.captcha);
    if (captchaError) return res.status(400).json({ error: captchaError, captcha: true });

    const email = String(req.body.email || '').trim().toLowerCase();
    const admin = await Admin.findOne({ email });
    // Same message for unknown email and wrong password
    const generic = 'Wrong email or password.';
    if (!admin || !admin.active) {
      await bcrypt.compare(String(req.body.password || ''), DUMMY_HASH);
      await audit(req, 'login_failed', 'admin', null, { email, reason: 'unknown or disabled' });
      return fail(res, 401, generic);
    }
    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      const mins = Math.ceil((admin.lockedUntil - Date.now()) / 60000);
      return fail(res, 423, `Too many wrong passwords. This admin account is locked for ${mins} more minute${mins === 1 ? '' : 's'}.`);
    }
    if (!(await bcrypt.compare(String(req.body.password || ''), admin.passwordHash))) {
      admin.failedLogins += 1;
      if (admin.failedLogins >= MAX_FAILS) {
        admin.failedLogins = 0;
        admin.lockedUntil = new Date(Date.now() + LOCK_MIN * 60 * 1000);
      }
      await admin.save();
      await audit(req, 'login_failed', 'admin', admin._id, { email, reason: 'wrong password' });
      return fail(res, 401, generic);
    }
    admin.failedLogins = 0;
    admin.lockedUntil = undefined;
    await admin.save();

    if (emailReady()) {
      const otp = await startOtp({ purpose: 'admin', email: admin.email, payload: { adminId: String(admin._id) } });
      return res.json({ step: 'email', ticket: signTicket(admin._id, 'email'), otpId: otp._id, email: maskEmail(admin.email) });
    }
    console.warn('⚠️  Admin login: email is not set up, so the email code step was skipped. Set BREVO_API_KEY + MAIL_FROM.');
    return res.json(await finishLogin(req, admin));
  } catch (err) {
    console.error('admin login:', err.message);
    fail(res, 500, 'Could not log in');
  }
});

async function finishLogin(req, admin, method = 'password + email code') {
  admin.lastLoginAt = new Date();
  admin.lastLoginIp = req.ip;
  await admin.save();
  req.admin = admin;
  await audit(req, 'login', 'admin', admin._id, { method, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
  return { token: signAdmin(admin), admin: admin.toPublic() };
}

// Step 2
router.post('/login/email', async (req, res) => {
  try {
    const adminId = readTicket(req.body.ticket, 'email');
    const { otp, error, status } = await verifyOtp(req.body.otpId, req.body.code, 'admin');
    if (error) return fail(res, status, error);
    if (otp.payload?.adminId !== adminId) return fail(res, 400, 'Wrong code.');
    const admin = await Admin.findById(adminId);
    if (!admin || !admin.active) return fail(res, 401, 'Account disabled.');
    res.json(await finishLogin(req, admin));
  } catch {
    fail(res, 401, 'Your login took too long. Please start again.');
  }
});

router.post('/login/resend', async (req, res) => {
  try {
    readTicket(req.body.ticket, 'email');
    const r = await resendOtp(req.body.otpId);
    if (r.error) return fail(res, r.status, r.error);
    res.json({ ok: true });
  } catch {
    fail(res, 401, 'Your login took too long. Please start again.');
  }
});

// ---------- Face ID login (no password needed) ----------
const challenges = new Map(); // id -> { challenge, expires, purpose, adminId }
setInterval(() => { const now = Date.now(); for (const [k, v] of challenges) if (v.expires < now) challenges.delete(k); }, 60000).unref();
const newChallenge = (data) => { const id = crypto.randomBytes(16).toString('hex'); challenges.set(id, { ...data, expires: Date.now() + 5 * 60 * 1000 }); return id; };
const takeChallenge = (id, purpose) => { const c = challenges.get(String(id || '')); challenges.delete(String(id || '')); return c && c.purpose === purpose && c.expires > Date.now() ? c : null; };

router.post('/passkey/options', async (req, res) => {
  if (ipLimited(req.ip)) return fail(res, 429, 'Too many attempts from this network. Try again in 15 minutes.');
  const { rpID } = rpFor(req);
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: [] });
  res.json({ options, challengeId: newChallenge({ challenge: options.challenge, purpose: 'login' }) });
});

router.post('/passkey/verify', async (req, res) => {
  try {
    const c = takeChallenge(req.body.challengeId, 'login');
    if (!c) return fail(res, 400, 'That took too long. Please try again.');
    const response = req.body.response || {};
    const pk = await AdminPasskey.findOne({ credentialId: String(response.id || '') });
    if (!pk) {
      await audit(req, 'login_failed', 'admin', null, { reason: 'unknown Face ID key' });
      return fail(res, 401, 'This Face ID isn’t linked to an admin account. Log in with your password, then add Face ID in My account.');
    }
    const admin = await Admin.findById(pk.admin);
    if (!admin || !admin.active) {
      await audit(req, 'login_failed', 'admin', pk.admin, { reason: 'disabled account (Face ID)' });
      return fail(res, 401, 'This admin account is disabled.');
    }
    if (admin.lockedUntil && admin.lockedUntil > new Date()) return fail(res, 423, 'This admin account is locked for a few minutes. Try again later.');
    const { rpID, origin } = rpFor(req);
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: pk.credentialId, publicKey: Buffer.from(pk.publicKey, 'base64url'), counter: pk.counter, transports: pk.transports },
    });
    if (!v.verified) throw new Error('not verified');
    pk.counter = v.authenticationInfo.newCounter;
    pk.lastUsedAt = new Date();
    await pk.save();
    res.json(await finishLogin(req, admin, `Face ID (${pk.deviceName})`));
  } catch (err) {
    console.error('admin passkey login:', err.message);
    await audit(req, 'login_failed', 'admin', null, { reason: 'Face ID check failed' });
    fail(res, 401, 'Face ID check failed. Please try again.');
  }
});

// ---------- Manage my Face ID devices (logged in) ----------
const shapeKey = (p) => ({ _id: String(p._id), deviceName: p.deviceName, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt, backedUp: p.backedUp });

router.get('/passkeys', requireAdmin, async (req, res) => {
  const list = await AdminPasskey.find({ admin: req.admin._id }).sort({ createdAt: -1 }).lean();
  res.json({ passkeys: list.map(shapeKey) });
});

router.post('/passkeys/options', requireAdmin, async (req, res) => {
  const existing = await AdminPasskey.find({ admin: req.admin._id }).lean();
  if (existing.length >= 10) return fail(res, 400, 'You can add up to 10 devices. Remove one first.');
  const { rpID } = rpFor(req);
  const options = await generateRegistrationOptions({
    rpName: 'Chat Net Admin',
    rpID,
    userID: new TextEncoder().encode(`admin:${req.admin._id}`),
    userName: req.admin.email,
    userDisplayName: `${req.admin.name} (Chat Net admin)`,
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  res.json({ options, challengeId: newChallenge({ challenge: options.challenge, purpose: 'register', adminId: String(req.admin._id) }) });
});

router.post('/passkeys/verify', requireAdmin, async (req, res) => {
  const c = takeChallenge(req.body.challengeId, 'register');
  if (!c || c.adminId !== String(req.admin._id)) return fail(res, 400, 'That took too long. Please try again.');
  const { rpID, origin } = rpFor(req);
  let v;
  try {
    v = await verifyRegistrationResponse({ response: req.body.response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  } catch (err) {
    console.error('admin passkey register:', err.message);
    return fail(res, 400, 'Could not set up Face ID on this device.');
  }
  if (!v.verified) return fail(res, 400, 'Could not set up Face ID on this device.');
  const cred = v.registrationInfo.credential;
  if (await AdminPasskey.exists({ credentialId: cred.id })) return fail(res, 409, 'This device is already added.');
  const pk = await AdminPasskey.create({
    admin: req.admin._id,
    credentialId: cred.id,
    publicKey: Buffer.from(cred.publicKey).toString('base64url'),
    counter: cred.counter,
    transports: cred.transports || req.body.response?.response?.transports || [],
    deviceName: String(req.body.deviceName || '').trim().slice(0, 60) || deviceNameFrom(req.headers['user-agent']),
    backedUp: v.registrationInfo.credentialBackedUp,
  });
  await audit(req, 'faceid_added', 'admin', req.admin._id, { device: pk.deviceName });
  res.status(201).json({ passkey: shapeKey(pk) });
});

router.delete('/passkeys/:id', requireAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Not found');
  const pk = await AdminPasskey.findOneAndDelete({ _id: req.params.id, admin: req.admin._id });
  if (!pk) return fail(res, 404, 'Not found');
  await audit(req, 'faceid_removed', 'admin', req.admin._id, { device: pk.deviceName });
  res.json({ ok: true });
});

router.get('/me', requireAdmin, (req, res) => res.json({ admin: req.admin.toPublic() }));

router.post('/logout', requireAdmin, async (req, res) => {
  await audit(req, 'logout', 'admin', req.admin._id);
  res.json({ ok: true });
});

// Log out of every device
router.post('/logout-all', requireAdmin, async (req, res) => {
  req.admin.sessionVersion += 1;
  await req.admin.save();
  await audit(req, 'logout_all_devices', 'admin', req.admin._id);
  res.json({ ok: true });
});

router.post('/password', requireAdmin, async (req, res) => {
  const { current, next } = req.body || {};
  if (!(await bcrypt.compare(String(current || ''), req.admin.passwordHash))) return fail(res, 400, 'Current password is wrong.');
  if (!strongPassword(next)) return fail(res, 400, 'New password needs 10+ characters with a letter, a number and a symbol.');
  req.admin.passwordHash = await bcrypt.hash(String(next), 12);
  req.admin.mustChangePassword = false;
  req.admin.sessionVersion += 1; // log out other devices
  await req.admin.save();
  await audit(req, 'password_changed', 'admin', req.admin._id);
  res.json({ ok: true, token: signAdmin(req.admin), admin: req.admin.toPublic() });
});

function strongPassword(p) {
  p = String(p || '');
  return p.length >= 10 && /[a-z]/i.test(p) && /\d/.test(p) && /[^a-z0-9]/i.test(p);
}

// Create the first owner from ADMIN_EMAIL / ADMIN_PASSWORD when there are no admins yet
async function bootstrapOwner() {
  try {
    if (await Admin.exists({})) return;
    const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = String(process.env.ADMIN_PASSWORD || '');
    if (!email || !password) {
      console.log('ℹ️  No admin yet. Set ADMIN_EMAIL and ADMIN_PASSWORD to create the first admin.');
      return;
    }
    if (!strongPassword(password)) {
      console.warn('⚠️  ADMIN_PASSWORD is too weak (needs 10+ chars, letter, number, symbol). Admin not created.');
      return;
    }
    await Admin.create({ email, name: 'Owner', role: 'owner', passwordHash: await bcrypt.hash(password, 12) });
    console.log(`👑 Created the first admin (owner): ${email}`);
  } catch (err) {
    console.error('admin bootstrap:', err.message);
  }
}

module.exports = { router, bootstrapOwner, strongPassword };
