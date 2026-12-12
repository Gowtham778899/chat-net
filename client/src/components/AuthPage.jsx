import { useRef, useState } from 'react';
import Background3D from './Background3D';
import Logo3D from './Logo3D';
import GoogleButton from './GoogleButton';
import Captcha from './Captcha';
import { api, setToken } from '../api';

export default function AuthPage({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', username: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [confirm, setConfirm] = useState('');
  const [captcha, setCaptcha] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const captchaRef = useRef(null);
  const cardRef = useRef(null);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (mode === 'register' && form.password !== confirm) {
      setError('');
      document.querySelector('input[autocomplete="new-password"].mismatch, input[placeholder="Type your password again"]')?.focus();
      return;
    }
    setBusy(true);
    try {
      const data = await api(`/auth/${mode}`, { method: 'POST', body: { ...form, captcha, captchaId } });
      setToken(data.token);
      onAuth(data.user);
    } catch (err) {
      setError(err.message);
      captchaRef.current?.refresh(); // every code works only once
    } finally {
      setBusy(false);
    }
  }

  async function google(credential) {
    setError('');
    setBusy(true);
    try {
      const data = await api('/auth/google', { method: 'POST', body: { credential } });
      setToken(data.token);
      onAuth(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === 'register';

  return (
    <div className="auth-page">
      <Background3D bubbles={18} dots={50} />
      <div className="auth-card" ref={cardRef}>
        <div className="auth-brand">
          <Logo3D size={48} />
          <div>
            <h1>Chat Net</h1>
            <p>Simple, private messaging and calls</p>
          </div>
        </div>

        <div className="auth-tabs">
          <button className={!isRegister ? 'active' : ''} onClick={() => { setMode('login'); setError(''); setConfirm(''); }} type="button">
            Log in
          </button>
          <button className={isRegister ? 'active' : ''} onClick={() => { setMode('register'); setError(''); setConfirm(''); }} type="button">
            Create account
          </button>
        </div>

        <form onSubmit={submit} className="auth-form">
          {isRegister && (
            <label>
              Your name
              <input value={form.name} onChange={set('name')} placeholder="e.g. Priya Sharma" autoComplete="name" required maxLength={40} />
            </label>
          )}
          <label>
            Username
            <input
              value={form.username}
              onChange={set('username')}
              placeholder="e.g. priya_s"
              autoComplete="username"
              autoCapitalize="none"
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              placeholder={isRegister ? 'At least 6 characters' : 'Your password'}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              required
            />
          </label>
          {isRegister && (
            <label>
              Confirm password
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Type your password again"
                autoComplete="new-password"
                required
                className={confirm && confirm !== form.password ? 'mismatch' : ''}
              />
              {confirm && confirm !== form.password && <span className="field-hint">Passwords do not match</span>}
            </label>
          )}
          <Captcha ref={captchaRef} value={captcha} onChange={setCaptcha} onId={setCaptchaId} />
          {error && <div className="auth-error">{error}</div>}
          <button className="btn-primary" disabled={busy}>
            {busy ? 'Please wait…' : isRegister ? 'Create account' : 'Log in'}
          </button>
        </form>

        <GoogleButton onCredential={google} disabled={busy} />
      </div>
    </div>
  );
}
