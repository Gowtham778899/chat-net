const nodemailer = require('nodemailer');

/*
  Sends emails (OTP codes). Set up ONE of these in server/.env and on Render → Environment:

  1) Brevo (free, works on Render's free plan):
       BREVO_API_KEY=xkeysib-...
       MAIL_FROM=yourname@gmail.com        (verified as a sender in Brevo)

  2) Gmail app password (works on your laptop; Render's FREE plan blocks this):
       SMTP_USER=yourname@gmail.com
       SMTP_PASS=abcd efgh ijkl mnop       (16-letter Google app password)

  With neither set, sign up works without email codes and "Forgot password" is hidden.
*/

const BREVO_API_KEY = (process.env.BREVO_API_KEY || '').replace(/\s+/g, ''); // ignore stray spaces or line breaks from pasting
const SMTP_USER = (process.env.SMTP_USER || '').trim();
const SMTP_PASS = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
const MAIL_FROM = (process.env.MAIL_FROM || SMTP_USER || '').trim();
const FROM_NAME = process.env.MAIL_FROM_NAME || 'Chat Net';

let transport = null;
if (!BREVO_API_KEY && SMTP_USER && SMTP_PASS) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 465,
    secure: (Number(process.env.SMTP_PORT) || 465) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10000,
  });
}

const emailReady = () => !!((BREVO_API_KEY && MAIL_FROM) || transport);

// Every HTML email gets the Chat Net logo at the top (served from client/public/logo-mail.png).
const SITE = (process.env.CLIENT_URL || 'https://chatnet.co.in').split(',')[0].replace(/\/$/, '');
const withLogo = (html) => html && html.replace(/(<body[^>]*>)/i, `$1<div style="text-align:center;padding:24px 0 0;"><img src="${SITE}/logo-mail.png" width="72" alt="Chat Net" style="display:inline-block;border:0;"></div>`);

async function sendMail({ to, subject, html, text }) {
  html = withLogo(html);
  if (BREVO_API_KEY && MAIL_FROM) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: { 'api-key': BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: FROM_NAME, email: MAIL_FROM }, to: [{ email: to }], subject, htmlContent: html, textContent: text }),
    });
    if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  if (transport) {
    await transport.sendMail({ from: `"${FROM_NAME}" <${MAIL_FROM}>`, to, subject, html, text });
    return;
  }
  throw new Error('Email is not set up on the server');
}

function otpEmail(code, purpose) {
  const title = purpose === 'reset' ? 'Reset your password' : 'Verify your email';
  const line = purpose === 'reset'
    ? 'Use this code to set a new password for your Chat Net account.'
    : 'Use this code to finish creating your Chat Net account.';
  const html = `<!doctype html><html><body style="margin:0;background:#2a2548;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#2a2548;padding:32px 12px;"><tr><td align="center">
    <table width="440" cellpadding="0" cellspacing="0" style="max-width:440px;background:#48426d;border-radius:24px;padding:32px;color:#ffffff;">
      <tr><td style="font-size:22px;font-weight:700;">💬 Chat Net</td></tr>
      <tr><td style="padding-top:18px;font-size:18px;font-weight:600;">${title}</td></tr>
      <tr><td style="padding-top:8px;font-size:14px;color:#d0cbe6;">${line}</td></tr>
      <tr><td align="center" style="padding:26px 0;">
        <div style="display:inline-block;background:#c9cfff;color:#1c1b29;font-size:34px;font-weight:700;letter-spacing:10px;padding:14px 24px 14px 34px;border-radius:16px;">${code}</div>
      </td></tr>
      <tr><td style="font-size:13px;color:#b3aed0;">The code expires in 10 minutes. If you didn't ask for it, you can ignore this email — nobody can use it without your email.</td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `${title}\n\nYour Chat Net code is ${code}\nIt expires in 10 minutes. If you didn't ask for it, ignore this email.`;
  return { subject: `${code} is your Chat Net code`, html, text };
}

// "Your password was changed" notice (no password inside).
// Sent after a user changes their own password or resets it with "Forgot password".
// (When an admin sets the password, admin/routes.js sends its own email with the new password.)
function passwordChangedEmail({ name, username, how, ip }) {
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
  const line = how === 'reset' ? 'was reset with "Forgot password"' : 'was changed from Settings';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
    <table width="460" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;padding:28px;color:#18181b;">
      <tr><td style="font-size:20px;font-weight:700;">Your Chat Net password was changed</td></tr>
      <tr><td style="padding-top:14px;font-size:15px;">Hi ${esc(name)}, the password for <b>@${esc(username)}</b> ${line}.</td></tr>
      <tr><td style="padding-top:12px;font-size:13px;color:#71717a;">When: ${esc(when)}${ip ? ` · IP: ${esc(ip)}` : ''}</td></tr>
      <tr><td style="padding-top:12px;font-size:13px;color:#52525b;">Your other devices were logged out.</td></tr>
      <tr><td style="padding-top:18px;font-size:14px;color:#18181b;"><b>Wasn't you?</b> Use "Forgot password" on the login page right away, then "Raise a concern" so our team can help.</td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `Hi ${name},\n\nThe password for @${username} ${line}.\nWhen: ${when}${ip ? ` (IP ${ip})` : ''}\nYour other devices were logged out.\n\nWasn't you? Use "Forgot password" on the login page right away, then "Raise a concern".`;
  return { subject: 'Your Chat Net password was changed', html, text };
}

// Send the notice in the background: never blocks or breaks the password change.
function notifyPasswordChanged(user, how, ip) {
  if (!user?.email || !emailReady()) return;
  sendMail({ to: user.email, ...passwordChangedEmail({ name: user.name, username: user.username, how, ip }) })
    .catch((err) => console.error('password notice email failed:', user.email, err.message));
}

module.exports = { emailReady, sendMail, otpEmail, notifyPasswordChanged };
