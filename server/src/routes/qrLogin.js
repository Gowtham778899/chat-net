// Log in on a computer by scanning a QR code with a phone that's already logged in
// (like WhatsApp Web).
//  1. The computer asks for a code: POST /api/qr-login -> { id, poll, link }
//  2. It shows `link` (chatnet.co.in/qr/<id>) as a QR code and checks /:id/status every 2 s
//  3. The phone opens the link (camera app or the in-app scanner), sees which device is
//     asking, and taps Approve -> POST /:id/approve
//  4. The computer's next status check gets a login token (once), and the code is gone.
// Codes last 2 minutes and work once. The account owner gets an email after every QR login.
const express = require('express');
const crypto = require('crypto');
const User = require('../models/User');
const { signToken, requireAuth } = require('../middleware/auth');
const { emailReady, sendMail } = require('../mailer');

const router = express.Router();
const sessions = new Map(); // id -> { poll, device, ip, created, expires, status, userId }
const TTL = 2 * 60e3;
const hash = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function deviceName(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) && !/Mobile/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown system';
  return `${browser} on ${os}`;
}

const perIp = new Map();
function allow(ip) {
  const t = Date.now(); const h = (perIp.get(ip) || []).filter((x) => t - x < 3600e3);
  if (h.length >= 40) return false;
  h.push(t); perIp.set(ip, h); return true;
}
setInterval(() => {
  const t = Date.now();
  for (const [id, s] of sessions) if (s.expires < t) sessions.delete(id);
  for (const [ip, h] of perIp) if (!h.some((x) => t - x < 3600e3)) perIp.delete(ip);
}, 60e3).unref();

const live = (id) => {
  const s = sessions.get(String(id || ''));
  if (!s) return null;
  if (s.expires < Date.now()) { sessions.delete(String(id)); return null; }
  return s;
};

// 1. A new code for the computer
router.post('/', (req, res) => {
  if (!allow(req.ip)) return res.status(429).json({ error: 'Too many QR codes. Try again in a while, or log in with your password.' });
  const id = crypto.randomBytes(18).toString('base64url');
  const poll = crypto.randomBytes(18).toString('base64url');
  const expires = Date.now() + TTL;
  sessions.set(id, { poll: hash(poll), device: deviceName(req.get('user-agent')), ip: req.ip, created: Date.now(), expires, status: 'pending' });
  res.status(201).json({ id, poll, expiresAt: new Date(expires), link: `${req.protocol}://${req.get('host')}/qr/${id}` });
});

// 2. The computer checks: still waiting, approved (here's your login) or expired
router.get('/:id/status', async (req, res) => {
  const s = live(req.params.id);
  if (!s || hash(req.query.poll) !== s.poll) return res.json({ status: 'expired' });
  if (s.status === 'denied') { sessions.delete(req.params.id); return res.json({ status: 'denied' }); }
  if (s.status !== 'approved') return res.json({ status: 'pending', expiresAt: new Date(s.expires) });
  sessions.delete(req.params.id); // the token is handed out once
  const user = await User.findById(s.userId);
  if (!user || user.banned || user.isBot) return res.json({ status: 'expired' });
  res.json({ status: 'approved', token: signToken(user._id, user.tokenVersion || 0), user: user.toSelf() });
});

// 3. The phone: which device is asking?
router.get('/:id', requireAuth, (req, res) => {
  const s = live(req.params.id);
  if (!s || s.status !== 'pending') return res.status(404).json({ error: 'This QR code has expired. Make a new one on the computer.' });
  res.json({ device: s.device, createdAt: new Date(s.created), expiresAt: new Date(s.expires) });
});

router.post('/:id/approve', requireAuth, async (req, res) => {
  const s = live(req.params.id);
  if (!s || s.status !== 'pending') return res.status(404).json({ error: 'This QR code has expired. Make a new one on the computer.' });
  const me = await User.findById(req.userId);
  if (!me || me.banned || me.isBot) return res.status(403).json({ error: 'Not allowed' });
  Object.assign(s, { status: 'approved', userId: String(me._id), expires: Date.now() + 60e3 });
  res.json({ ok: true, device: s.device });
  // Security email (if email is set up)
  if (emailReady() && me.email) {
    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    sendMail({
      to: me.email,
      subject: 'New login to your Chat Net account',
      text: `Hi ${me.name},\n\nYour account was just logged in on ${s.device} by scanning a QR code with your phone (${when}, India time).\n\nIf this wasn't you, open Chat Net → Profile → Security, change your password and log out of all other devices.`,
      html: `<!doctype html><html><body style="margin:0;background:#efedf8;font-family:Segoe UI,Arial,sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center"><table width="460" cellpadding="0" cellspacing="0" style="max-width:460px;background:#fff;border-radius:24px;padding:28px;color:#1c1b29;">
        <tr><td style="font-size:20px;font-weight:700;">New login to your account</td></tr>
        <tr><td style="padding-top:10px;font-size:15px;color:#3f3d52;">Hi ${esc(me.name)}, your Chat Net account was just logged in on <b>${esc(s.device)}</b> by scanning a QR code with your phone.</td></tr>
        <tr><td style="padding-top:8px;font-size:13px;color:#6a6880;">${esc(when)} (India time)</td></tr>
        <tr><td style="padding-top:16px;font-size:14px;color:#3f3d52;">If this wasn't you, open Chat Net → <b>Profile → Security</b>, change your password and log out of all other devices.</td></tr>
      </table></td></tr></table></body></html>`,
    }).catch(() => {});
  }
});

router.post('/:id/deny', requireAuth, (req, res) => {
  const s = live(req.params.id);
  if (s && s.status === 'pending') s.status = 'denied';
  res.json({ ok: true });
});

module.exports = router;
module.exports._sessions = sessions;
