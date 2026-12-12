const crypto = require('crypto');
const Otp = require('./models/Otp');
const { sendMail, otpEmail } = require('./mailer');

const TTL = 10 * 60 * 1000;   // code valid for 10 minutes
const MAX_ATTEMPTS = 5;       // wrong tries per code
const RESEND_WAIT = 30 * 1000; // seconds between resends
const MAX_SENDS = 5;
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const hash = (id, code) => crypto.createHmac('sha256', SECRET).update(`${id}:${code}`).digest('hex');

// "gowtham@gmail.com" → "g•••••m@gmail.com"
function maskEmail(email) {
  const [name, domain] = (email || '').split('@');
  if (!domain) return '';
  return `${name[0]}${'•'.repeat(Math.max(1, name.length - 2))}${name.length > 1 ? name.at(-1) : ''}@${domain}`;
}

async function startOtp({ purpose, email, payload }) {
  const code = newCode();
  const otp = new Otp({ purpose, email, payload, codeHash: 'x', expiresAt: new Date(Date.now() + TTL) });
  otp.codeHash = hash(otp._id, code);
  await otp.save();
  if (email) await sendMail({ to: email, ...otpEmail(code, purpose) });
  return otp;
}

async function resendOtp(id) {
  const otp = await Otp.findById(id).catch(() => null);
  if (!otp || otp.expiresAt < new Date()) return { error: 'This code has expired. Please start again.', status: 410 };
  const wait = RESEND_WAIT - (Date.now() - otp.lastSentAt.getTime());
  if (wait > 0) return { error: `Please wait ${Math.ceil(wait / 1000)} seconds before asking for a new code.`, status: 429 };
  if (otp.sends >= MAX_SENDS) return { error: 'Too many codes sent. Please start again later.', status: 429 };
  const code = newCode();
  otp.codeHash = hash(otp._id, code);
  otp.attempts = 0;
  otp.sends += 1;
  otp.lastSentAt = new Date();
  otp.expiresAt = new Date(Date.now() + TTL);
  await otp.save();
  if (otp.email) await sendMail({ to: otp.email, ...otpEmail(code, otp.purpose) });
  return { ok: true };
}

// Checks a code. Returns { otp } on success (and deletes it), or { error, status }.
async function verifyOtp(id, code, purpose) {
  const otp = await Otp.findById(id).catch(() => null);
  if (!otp || otp.purpose !== purpose || otp.expiresAt < new Date())
    return { error: 'This code has expired. Please ask for a new one.', status: 410 };
  if (otp.attempts >= MAX_ATTEMPTS) return { error: 'Too many wrong tries. Ask for a new code.', status: 429 };
  const given = (code || '').toString().replace(/\D/g, '');
  const ok = given.length === 6 && crypto.timingSafeEqual(Buffer.from(hash(otp._id, given)), Buffer.from(otp.codeHash));
  if (!ok) {
    otp.attempts += 1;
    await otp.save();
    const left = MAX_ATTEMPTS - otp.attempts;
    return { error: left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Ask for a new code.', status: 400 };
  }
  await otp.deleteOne();
  return { otp };
}

module.exports = { startOtp, resendOtp, verifyOtp, maskEmail };
