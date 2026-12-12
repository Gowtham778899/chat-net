import { useRef, useState } from 'react';
import Captcha from '../components/Captcha';
import OtpInput from '../components/OtpInput';
import { adminApi } from './adminApi';

// Step 1: email + password + captcha. Step 2: 6-digit code from email.
export default function AdminLogin({ onDone }) {
  const [step, setStep] = useState('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [captcha, setCaptcha] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const captchaRef = useRef(null);
  const [ticket, setTicket] = useState('');
  const [otpId, setOtpId] = useState('');
  const [masked, setMasked] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handle = (d) => {
    if (d.token) return onDone(d);
    if (d.step === 'email') {
      setTicket(d.ticket); setOtpId(d.otpId); setMasked(d.email); setStep('email'); setCode('');
    }
  };

  async function submitPassword(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      handle(await adminApi('/auth/login', { method: 'POST', body: { email, password, captcha, captchaId } }));
      setPassword('');
    } catch (err) {
      setError(err.message);
      captchaRef.current?.refresh();
    } finally { setBusy(false); }
  }

  async function submitCode(c = code) {
    if (!/^\d{6}$/.test(c) || busy) return;
    setBusy(true); setError('');
    try {
      handle(await adminApi('/auth/login/email', { method: 'POST', body: { ticket, otpId, code: c } }));
    } catch (err) {
      setError(err.message); setCode('');
      if (err.status === 401) setStep('password');
    } finally { setBusy(false); }
  }

  async function resend() {
    setError('');
    try { await adminApi('/auth/login/resend', { method: 'POST', body: { ticket, otpId } }); setError('A new code was sent.'); }
    catch (err) { setError(err.message); }
  }

  return (
    <div className="adm-login">
      <div className="adm-login-card">
        <div className="adm-login-brand">
          <img src="/logo.svg" alt="" width="44" height="44" />
          <div><h1>Chat Net Admin</h1><p>Authorised staff only. Every action is logged.</p></div>
        </div>
        <div className="adm-steps"><span className={step === 'password' ? 'on' : 'done'}>1 Password</span><i /><span className={step === 'email' ? 'on' : ''}>2 Email code</span></div>

        {step === 'password' && (
          <form onSubmit={submitPassword} className="auth-form">
            <label>Admin email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus /></label>
            <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
            <Captcha ref={captchaRef} value={captcha} onChange={setCaptcha} onId={setCaptchaId} />
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
          </form>
        )}

        {step === 'email' && (
          <div className="auth-form otp-step">
            <div className="otp-icon" aria-hidden="true">✉️</div>
            <h2>Check your email</h2>
            <p className="otp-sub">Enter the code sent to <strong>{masked}</strong></p>
            <OtpInput value={code} onChange={setCode} onComplete={submitCode} disabled={busy} />
            {error && <div className={error.startsWith('A new') ? 'auth-notice' : 'auth-error'}>{error}</div>}
            <button className="btn-primary" type="button" onClick={() => submitCode()} disabled={busy || !/^\d{6}$/.test(code)}>{busy ? 'Checking…' : 'Log in'}</button>
            <p className="otp-resend"><button type="button" onClick={resend}>Resend code</button> · <button type="button" onClick={() => setStep('password')}>Start over</button></p>
          </div>
        )}
      </div>
    </div>
  );
}
