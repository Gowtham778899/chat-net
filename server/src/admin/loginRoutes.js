const express = require('express');
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin');
const { emailReady } = require('../mailer');
const { startOtp, resendOtp, verifyOtp, maskEmail } = require('../otp');
const { checkCaptcha } = require('../captcha');
const { signTicket, readTicket, signAdmin, requireAdmin, audit } = require('./auth');

/*
  Admin login — two steps, every time:
    1. email + password (+ captcha)   → locks for 15 min after 5 wrong passwords
    2. 6-digit code sent to the admin's email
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

async function finishLogin(req, admin) {
  admin.lastLoginAt = new Date();
  admin.lastLoginIp = req.ip;
  await admin.save();
  req.admin = admin;
  await audit(req, 'login', 'admin', admin._id, { ua: String(req.headers['user-agent'] || '').slice(0, 120) });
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
