import { useEffect, useRef, useState } from 'react';
import Background3D from './Background3D';
import Logo3D from './Logo3D';
import GoogleButton from './GoogleButton';
import Captcha from './Captcha';
import OtpInput from './OtpInput';
import GuestConcern from './GuestConcern';
import { BackIcon } from './Icons';
import { startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { api, setToken } from '../api';

// Screens: login · register · verify (sign-up code) · forgot (ask for code) · reset (code + new password)
export default function AuthPage({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', username: '', email: '', password: '' });
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [emailOtp, setEmailOtp] = useState(false);
  const [concern, setConcern] = useState(false);

  const [captcha, setCaptcha] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const captchaRef = useRef(null);

  // OTP state
  const [otpId, setOtpId] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [identifier, setIdentifier] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newPass2, setNewPass2] = useState('');

  useEffect(() => {
    api('/auth/config').then((d) => setEmailOtp(!!d.emailOtp)).catch(() => {});
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const go = (m) => {
    setMode(m);
    setError('');
    setNotice('');
    setCode('');
    if (m === 'login' || m === 'register') setConfirm('');
  };
  const done = (data) => {
    setToken(data.token);
    onAuth(data.user);
  };
  const failed = (err) => {
    setError(err.message);
    captchaRef.current?.refresh(); // every captcha works only once
  };

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (mode === 'register' && form.password !== confirm) return;
    setBusy(true);
    try {
      const data = await api(`/auth/${mode}`, { method: 'POST', body: { ...form, captcha, captchaId } });
      if (data.otpRequired) {
        setOtpId(data.otpId);
        setOtpEmail(data.email);
        setCooldown(30);
        go('verify');
      } else done(data);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  async function verifySignup(c = code) {
    if (!/^\d{6}$/.test(c) || busy) return;
    setBusy(true);
    setError('');
    try {
      done(await api('/auth/register/verify', { method: 'POST', body: { otpId, code: c } }));
    } catch (err) {
      setError(err.message);
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  async function askReset(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await api('/auth/forgot', { method: 'POST', body: { identifier, captcha, captchaId } });
      setOtpId(d.otpId);
      setOtpEmail(d.email || '');
      setCooldown(30);
      go('reset');
      setNotice(d.email ? `We sent a 6-digit code to ${d.email}` : d.message);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  async function doReset(e) {
    e.preventDefault();
    if (newPass !== newPass2) return setError('Passwords do not match');
    setBusy(true);
    setError('');
    try {
      done(await api('/auth/forgot/verify', { method: 'POST', body: { otpId, code, password: newPass } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (cooldown > 0) return;
    setError('');
    try {
      await api('/auth/otp/resend', { method: 'POST', body: { otpId } });
      setCooldown(30);
      setCode('');
      setNotice('A new code is on its way. Check your inbox (and spam folder).');
    } catch (err) {
      setError(err.message);
    }
  }

  async function faceId() {
    setError('');
    setBusy(true);
    try {
      const { options, challengeId } = await api('/auth/passkey/options', { method: 'POST' });
      const response = await startAuthentication({ optionsJSON: options });
      done(await api('/auth/passkey/verify', { method: 'POST', body: { challengeId, response } }));
    } catch (err) {
      if (err.name === 'NotAllowedError') setError('Face ID was cancelled. Try again or use your password.');
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function google(credential) {
    setError('');
    setBusy(true);
    try {
      done(await api('/auth/google', { method: 'POST', body: { credential } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === 'register';
  const showTabs = mode === 'login' || mode === 'register';

  const resendLine = (
    <p className="otp-resend">
      Didn’t get it?{' '}
      <button type="button" onClick={resend} disabled={cooldown > 0}>
        {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
      </button>
    </p>
  );

  return (
    <div className="auth-page">
      <Background3D bubbles={18} dots={50} />
      <div className="auth-card">
        <div className="auth-brand">
          <Logo3D size={48} />
          <div>
            <h1>Chat Net</h1>
            <p>Simple, private messaging and calls</p>
          </div>
        </div>

        {showTabs && (
          <div className="auth-tabs">
            <button className={!isRegister ? 'active' : ''} onClick={() => go('login')} type="button">Log in</button>
            <button className={isRegister ? 'active' : ''} onClick={() => go('register')} type="button">Create account</button>
          </div>
        )}

        {/* ---------- Log in / Create account ---------- */}
        {showTabs && (
          <form onSubmit={submit} className="auth-form">
            {isRegister && (
              <label>
                Your name
                <input value={form.name} onChange={set('name')} placeholder="e.g. Priya Sharma" autoComplete="name" required maxLength={40} />
              </label>
            )}
            <label>
              {isRegister ? 'Username' : 'Username or email'}
              <input value={form.username} onChange={set('username')} placeholder={isRegister ? 'e.g. priya_s' : 'priya_s or priya@gmail.com'} autoComplete="username" autoCapitalize="none" required />
            </label>
            {isRegister && (
              <label>
                Email
                <input type="email" value={form.email} onChange={set('email')} placeholder="you@gmail.com" autoComplete="email" autoCapitalize="none" required maxLength={120} />
              </label>
            )}
            <label>
              <span className="label-row">
                Password
                {!isRegister && emailOtp && (
                  <button type="button" className="link-btn" onClick={() => { setIdentifier(form.username); go('forgot'); }}>Forgot password?</button>
                )}
              </span>
              <input type="password" value={form.password} onChange={set('password')} placeholder={isRegister ? 'At least 6 characters' : 'Your password'} autoComplete={isRegister ? 'new-password' : 'current-password'} required />
            </label>
            {isRegister && (
              <label>
                Confirm password
                <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Type your password again" autoComplete="new-password" required className={confirm && confirm !== form.password ? 'mismatch' : ''} />
                {confirm && confirm !== form.password && <span className="field-hint">Passwords do not match</span>}
              </label>
            )}
            <Captcha ref={captchaRef} value={captcha} onChange={setCaptcha} onId={setCaptchaId} />
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" disabled={busy}>
              {busy ? 'Please wait…' : isRegister ? (emailOtp ? 'Send code to my email' : 'Create account') : 'Log in'}
            </button>
            {isRegister && <p className="auth-legal">By creating an account you agree that messages may be reviewed by the Chat Net team to keep people safe (for example after a report, or if spam or threats are detected).</p>}
          </form>
        )}

        {/* ---------- Sign up: enter the code ---------- */}
        {mode === 'verify' && (
          <div className="auth-form otp-step">
            <button type="button" className="otp-back" onClick={() => go('register')}><BackIcon size={18} /> Change details</button>
            <div className="otp-icon" aria-hidden="true">✉️</div>
            <h2>Check your email</h2>
            <p className="otp-sub">Enter the 6-digit code we sent to <strong>{otpEmail}</strong></p>
            <OtpInput value={code} onChange={setCode} onComplete={verifySignup} disabled={busy} />
            {notice && <div className="auth-notice">{notice}</div>}
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" type="button" onClick={() => verifySignup()} disabled={busy || !/^\d{6}$/.test(code)}>
              {busy ? 'Checking…' : 'Verify & create account'}
            </button>
            {resendLine}
          </div>
        )}

        {/* ---------- Forgot password: ask for a code ---------- */}
        {mode === 'forgot' && (
          <form onSubmit={askReset} className="auth-form otp-step">
            <button type="button" className="otp-back" onClick={() => go('login')}><BackIcon size={18} /> Back to log in</button>
            <div className="otp-icon" aria-hidden="true">🔑</div>
            <h2>Forgot password?</h2>
            <p className="otp-sub">Enter your username or email. We’ll email you a code to set a new password.</p>
            <label>
              Username or email
              <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="priya_s or priya@gmail.com" autoCapitalize="none" autoComplete="username" required />
            </label>
            <Captcha ref={captchaRef} value={captcha} onChange={setCaptcha} onId={setCaptchaId} />
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
          </form>
        )}

        {/* ---------- Forgot password: code + new password ---------- */}
        {mode === 'reset' && (
          <form onSubmit={doReset} className="auth-form otp-step">
            <button type="button" className="otp-back" onClick={() => go('forgot')}><BackIcon size={18} /> Back</button>
            <div className="otp-icon" aria-hidden="true">🔐</div>
            <h2>Set a new password</h2>
            {notice && <p className="otp-sub">{notice}</p>}
            <OtpInput value={code} onChange={setCode} disabled={busy} />
            <label>
              New password
              <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" required minLength={6} />
            </label>
            <label>
              Confirm new password
              <input type="password" value={newPass2} onChange={(e) => setNewPass2(e.target.value)} placeholder="Type it again" autoComplete="new-password" required className={newPass2 && newPass2 !== newPass ? 'mismatch' : ''} />
              {newPass2 && newPass2 !== newPass && <span className="field-hint">Passwords do not match</span>}
            </label>
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" disabled={busy || !/^\d{6}$/.test(code)}>{busy ? 'Saving…' : 'Save password & log in'}</button>
            {otpEmail && resendLine}
          </form>
        )}

        {mode === 'login' && browserSupportsWebAuthn() && (
          <button type="button" className="faceid-btn" onClick={faceId} disabled={busy}>
            <span className="faceid-ic" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5a3.5 3.5 0 0 0 5 0" /></svg>
            </span>
            Log in with Face ID / fingerprint
          </button>
        )}
        {showTabs && <GoogleButton onCredential={google} disabled={busy} />}

        <button type="button" className="concern-link" onClick={() => setConcern(true)}>
          <span aria-hidden="true">🛟</span> Need help? <b>Raise a concern</b>
        </button>
      </div>
      {concern && <GuestConcern onClose={() => setConcern(false)} />}
    </div>
  );
}
