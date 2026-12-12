import { useEffect, useState } from 'react';
import { startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import Avatar from './Avatar';
import { api, setToken } from '../api';
import { BackIcon, TrashIcon } from './Icons';

const when = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export function SubPanel({ title, onBack, children }) {
  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onBack} aria-label="Back"><BackIcon /></button>
        <h2>{title}</h2>
      </div>
      <div className="list profile account">{children}</div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <label className="acc-toggle">
      <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      <i aria-hidden="true" />
    </label>
  );
}

// ---------- Privacy ----------
export function PrivacyPanel({ me, onBack, onUserUpdate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = async (body) => {
    setBusy(true); setError('');
    try { const d = await api('/account/privacy', { method: 'PATCH', body }); onUserUpdate(d.user); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const p = me.privacy || { hideLastSeen: false, readReceipts: true };
  return (
    <SubPanel title="Privacy" onBack={onBack}>
      <div className="acc-card">
        <Toggle label="Show when I'm online" hint="Others see “online” and your last seen time. Turn off to hide both." checked={!p.hideLastSeen} onChange={(v) => set({ hideLastSeen: !v })} disabled={busy} />
        <Toggle label="Read receipts (blue ticks)" hint="When off, people won't see when you've read their messages." checked={p.readReceipts} onChange={(v) => set({ readReceipts: v })} disabled={busy} />
      </div>
      {error && <div className="auth-error acc-pad">{error}</div>}
      <p className="profile-note">Blocked people can't message or call you. Manage them in <b>Blocked contacts</b>.</p>
    </SubPanel>
  );
}

// ---------- Blocked contacts ----------
export function BlockedPanel({ onBack, onUserUpdate }) {
  const [list, setList] = useState(null);
  const load = () => api('/account').then((d) => setList(d.blocked)).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const unblock = async (u) => {
    const d = await api(`/account/block/${u._id}`, { method: 'DELETE' });
    onUserUpdate(d.user);
    load();
  };
  return (
    <SubPanel title="Blocked contacts" onBack={onBack}>
      <p className="profile-note">Blocked people can't message or call you, and you can't message them. They aren't told you blocked them.</p>
      {!list ? <p className="empty-note">Loading…</p> : list.length === 0 ? <p className="empty-note">You haven't blocked anyone.</p> : list.map((u) => (
        <div key={u._id} className="acc-row">
          <Avatar user={u} size={42} />
          <div className="acc-row-body"><strong>{u.name}</strong><small>@{u.username}</small></div>
          <button className="acc-btn" onClick={() => unblock(u)}>Unblock</button>
        </div>
      ))}
      <p className="profile-note">To block someone, open your chat with them and tap <b>⋮ → Block</b>.</p>
    </SubPanel>
  );
}

// ---------- Security & Face ID ----------
export function SecurityPanel({ me, onBack, onUserUpdate, getSocketId }) {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const supported = browserSupportsWebAuthn();
  const load = () => api('/account').then(setData).catch((e) => setMsg({ text: e.message, kind: 'error' }));
  useEffect(() => { load(); }, []);
  const note = (text, kind = 'ok') => setMsg({ text, kind });

  const addFaceId = async () => {
    setBusy(true); note('');
    try {
      const { options } = await api('/account/passkeys/options', { method: 'POST' });
      const response = await startRegistration({ optionsJSON: options });
      await api('/account/passkeys/verify', { method: 'POST', body: { response } });
      note('Face ID is on for this device. Next time, tap “Log in with Face ID”.');
      load();
    } catch (e) {
      note(e.name === 'NotAllowedError' ? 'Cancelled — Face ID was not added.' : e.name === 'InvalidStateError' ? 'This device is already added.' : e.message, 'error');
    } finally { setBusy(false); }
  };
  const remove = async (p) => {
    if (!confirm(`Remove Face ID for “${p.deviceName}”?`)) return;
    try { await api(`/account/passkeys/${p._id}`, { method: 'DELETE' }); load(); } catch (e) { note(e.message, 'error'); }
  };
  const changePassword = async (e) => {
    e.preventDefault(); setBusy(true); note('');
    try {
      const d = await api('/account/password', { method: 'POST', body: { current: cur, next, socketId: getSocketId?.() } });
      setToken(d.token); onUserUpdate(d.user); setCur(''); setNext('');
      note('Password saved. Your other devices were logged out.');
    } catch (er) { note(er.message, 'error'); } finally { setBusy(false); }
  };
  const logoutOthers = async () => {
    if (!confirm('Log out of Chat Net on all your other phones and computers?')) return;
    try { const d = await api('/account/logout-others', { method: 'POST', body: { socketId: getSocketId?.() } }); setToken(d.token); onUserUpdate(d.user); note('All other devices were logged out.'); }
    catch (e) { note(e.message, 'error'); }
  };

  return (
    <SubPanel title="Security" onBack={onBack}>
      {msg.text && <div className={`${msg.kind === 'error' ? 'auth-error' : 'auth-notice'} acc-pad`}>{msg.text}</div>}

      <h3 className="acc-h">🔐 Face ID &amp; fingerprint</h3>
      <div className="acc-card">
        <p className="acc-text">Log in with Face ID, Touch ID, your fingerprint or Windows Hello — no password needed. Your face or fingerprint never leaves your device.</p>
        {supported ? <button className="btn-primary" onClick={addFaceId} disabled={busy}>{busy ? 'Waiting for your device…' : '+ Add Face ID on this device'}</button>
          : <p className="acc-text warn">This browser doesn't support Face ID / passkeys. Try Safari on iPhone or Chrome.</p>}
        {data?.passkeys?.length > 0 && (
          <div className="acc-list">
            {data.passkeys.map((p) => (
              <div key={p._id} className="acc-row slim">
                <span className="acc-dev" aria-hidden="true">{/iPhone|iPad|Android/.test(p.deviceName) ? '📱' : '💻'}</span>
                <div className="acc-row-body"><strong>{p.deviceName}</strong><small>Added {when(p.createdAt)}{p.lastUsedAt ? ` · last used ${when(p.lastUsedAt)}` : ''}{p.backedUp ? ' · synced' : ''}</small></div>
                <button className="icon-btn" onClick={() => remove(p)} aria-label={`Remove ${p.deviceName}`}><TrashIcon size={18} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <h3 className="acc-h">🔑 {me.hasPassword ? 'Change password' : 'Set a password'}</h3>
      <form className="acc-card auth-form" onSubmit={changePassword}>
        {!me.hasPassword && <p className="acc-text">You sign in with Google. Set a password to also log in with your username.</p>}
        {me.hasPassword && <label>Current password<input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required /></label>}
        <label>New password<input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={6} placeholder="At least 6 characters" required /></label>
        <button className="btn-primary" disabled={busy}>Save password</button>
      </form>

      <h3 className="acc-h">📱 Devices</h3>
      <div className="acc-card">
        <p className="acc-text">Lost a phone or used a friend's laptop? Log out everywhere except here.</p>
        <button className="acc-btn wide" onClick={logoutOthers}>Log out of all other devices</button>
      </div>
      {me.email && <p className="profile-note">Account email: {me.email}{me.emailVerified ? ' (verified)' : ''}</p>}
    </SubPanel>
  );
}
