// 'Need help? Raise a concern' form on the login page, works without an account.
// Styles: styles/auth.css
import { useRef, useState } from 'react';
import { api } from '../api';
import Captcha from './Captcha';
import { CloseIcon } from './Icons';

const CATS = [['account', "Can't log in / account"], ['bug', 'Something is broken'], ['calls', 'Calls'], ['abuse', 'Abuse / safety'], ['feedback', 'Feedback / idea'], ['other', 'Other']];

// Raise a concern without logging in (from the login page). Replies come by email.
export default function GuestConcern({ onClose }) {
  const [form, setForm] = useState({ name: '', email: '', category: 'account', subject: '', text: '' });
  const [captcha, setCaptcha] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const captchaRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ref, setRef] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { const d = await api('/support/public/tickets', { method: 'POST', body: { ...form, captcha, captchaId } }); setRef(d.ref); }
    catch (err) { setError(err.message); captchaRef.current?.refresh(); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-label="Raise a concern" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-x" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        {ref ? (
          <div className="modal-done">
            <div className="otp-icon">📨</div>
            <h2>Concern sent</h2>
            <p className="otp-sub">Thanks, {form.name.split(' ')[0]}! Our team will reply to <strong>{form.email}</strong>. Your reference is <strong>#{ref}</strong>.</p>
            <button className="btn-primary" onClick={onClose}>Done</button>
          </div>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            <h2 className="modal-title">Raise a concern</h2>
            <p className="otp-sub">Can't log in or have a problem? Tell us and we'll reply by email.</p>
            <div className="concern-row">
              <label>Your name<input value={form.name} onChange={set('name')} maxLength={60} required autoComplete="name" /></label>
              <label>Email<input type="email" value={form.email} onChange={set('email')} maxLength={120} required autoComplete="email" placeholder="you@gmail.com" /></label>
            </div>
            <label>Topic<select value={form.category} onChange={set('category')}>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Subject<input value={form.subject} onChange={set('subject')} maxLength={120} required placeholder="e.g. I didn't get the sign-up code" /></label>
            <label>What happened?<textarea rows={4} value={form.text} onChange={set('text')} maxLength={4000} required placeholder="Describe the problem" /></label>
            <Captcha ref={captchaRef} value={captcha} onChange={setCaptcha} onId={setCaptchaId} />
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send concern'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
