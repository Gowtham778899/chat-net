// Mood status, focus mode and chat-lock PIN screens (from Profile). Styles: styles/panels.css
import { useState } from 'react';
import { SubPanel } from './AccountPanels';
import Avatar from './Avatar';
import Modal from './Modal';
import { api, setChatLock } from '../api';
import { moodLine, whenText } from '../utils';

const PRESETS = [['📚', 'Studying'], ['🎮', 'Gaming'], ['💼', 'Busy'], ['😎', 'Chilling'], ['😴', 'Sleeping'], ['✈️', 'Travelling'], ['💪', 'Workout'], ['🎉', 'Partying'], ['🍽️', 'Eating'], ['🙂', 'Feeling good']];

// ---------- Mood / vibe ----------
export function MoodPanel({ me, onBack, onUserUpdate }) {
  const [emoji, setEmoji] = useState(me.mood?.emoji || '');
  const [text, setText] = useState(me.mood?.text || '');
  const [song, setSong] = useState(me.mood?.song || '');
  const [hours, setHours] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => { setBusy(true); setError(''); try { onUserUpdate((await fn()).user); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return (
    <SubPanel title="Mood & vibe" onBack={onBack}>
      <p className="profile-note">Show how you’re feeling next to your name. Everyone who chats with you can see it.</p>
      {me.mood && <div className="acc-card mood-now"><strong>Right now</strong><span>{moodLine(me)}</span></div>}
      <div className="acc-card pad">
        <p className="tool-label">Pick a vibe</p>
        <div className="mood-grid">
          {PRESETS.map(([e, t]) => (
            <button key={t} className={emoji === e && text === t ? 'on' : ''} onClick={() => { setEmoji(e); setText(t); }}><span>{e}</span>{t}</button>
          ))}
        </div>
        <label className="pad-label">Or write your own
          <input value={text} maxLength={30} onChange={(e) => setText(e.target.value)} placeholder="e.g. Exam week 😵" />
        </label>
        <label className="pad-label">🎵 Now playing (optional)
          <input value={song} maxLength={60} onChange={(e) => setSong(e.target.value)} placeholder="Song name" />
        </label>
        <p className="tool-label">Show it for</p>
        <div className="chip-row">
          {[[1, '1 hour'], [4, '4 hours'], [24, '1 day'], [0, 'Until I change it']].map(([h, l]) => <button key={h} className={hours === h ? 'on' : ''} onClick={() => setHours(h)}>{l}</button>)}
        </div>
        {error && <div className="auth-error">{error}</div>}
        <button className="btn-primary" disabled={busy || (!emoji && !text.trim() && !song.trim())} onClick={() => run(() => api('/vibe/mood', { method: 'PUT', body: { emoji, text, song, hours } }))}>{busy ? 'Saving…' : 'Save mood'}</button>
        {me.mood && <button className="link-btn center" disabled={busy} onClick={() => run(() => api('/vibe/mood', { method: 'DELETE' }))}>Clear my mood</button>}
      </div>
    </SubPanel>
  );
}

// ---------- Focus mode ----------
const FOCUS_TIMES = [[30, '30 min'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']];
export function FocusPanel({ me, conversations = [], onBack, onUserUpdate }) {
  const people = conversations.filter((c) => !c.user.isGroup).map((c) => c.user);
  const [minutes, setMinutes] = useState(120);
  const [allowed, setAllowed] = useState(() => me.focus?.allowed || []);
  const [reply, setReply] = useState(me.focus?.reply || 'Studying right now, will reply later 📚');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const on = !!me.focus;
  const run = async (fn) => { setBusy(true); setError(''); try { onUserUpdate((await fn()).user); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const toggle = (id) => setAllowed((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  return (
    <SubPanel title="Focus mode" onBack={onBack}>
      <p className="profile-note">Perfect for exams. Only the people you pick can reach you. Everyone else gets your auto-reply once, their calls show as missed, and groups are muted.</p>
      {on && (
        <div className="acc-card focus-on">
          <strong>🎯 Focus mode is on</strong>
          <span>Until {whenText(me.focus.until)}</span>
          <button className="btn-primary small" disabled={busy} onClick={() => run(() => api('/vibe/focus', { method: 'DELETE' }))}>Stop focus mode</button>
        </div>
      )}
      <div className="acc-card pad">
        <p className="tool-label">{on ? 'Change it' : 'For how long?'}</p>
        <div className="chip-row">
          {FOCUS_TIMES.map(([m, l]) => <button key={m} className={minutes === m ? 'on' : ''} onClick={() => setMinutes(m)}>{l}</button>)}
        </div>
        <label className="pad-label">Auto-reply
          <input value={reply} maxLength={140} onChange={(e) => setReply(e.target.value)} />
        </label>
        <p className="tool-label">Who can still reach you? ({allowed.length})</p>
        <div className="split-list">
          {people.length === 0 && <p className="empty-note">Start a chat with someone first, then you can pick them here.</p>}
          {people.map((u) => (
            <button key={u._id} type="button" className={`split-row ${allowed.includes(u._id) ? 'on' : ''}`} onClick={() => toggle(u._id)}>
              <Avatar user={u} size={30} /><span>{u.name}</span><i>{allowed.includes(u._id) ? '✓' : ''}</i>
            </button>
          ))}
        </div>
        {error && <div className="auth-error">{error}</div>}
        <button className="btn-primary" disabled={busy} onClick={() => run(() => api('/vibe/focus', { method: 'PUT', body: { minutes, allowed, reply } }))}>{busy ? 'Starting…' : on ? 'Update focus mode' : 'Start focus mode'}</button>
      </div>
    </SubPanel>
  );
}

// ---------- Secret chats ----------
function PinField({ label, value, onChange, autoFocus }) {
  return (
    <label className="pad-label">{label}
      <input className="pin-input" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={value} autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••" />
    </label>
  );
}

export function SecretChatsPanel({ me, conversations = [], onBack, onUserUpdate }) {
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const has = !!me.hasChatPin;
  const locked = (me.lockedChats || []).map((id) => conversations.find((c) => c.user._id === id)?.user).filter(Boolean);
  const save = async () => {
    setError(''); setDone('');
    if (pin !== again) return setError('The two PINs don’t match.');
    setBusy(true);
    try { const d = await api('/secret/pin', { method: 'POST', body: { pin, current } }); onUserUpdate(d.user); setCurrent(''); setPin(''); setAgain(''); setDone(has ? 'PIN changed.' : 'PIN created. Now open a chat, tap ⋮ and choose “Lock chat”.'); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm('Turn off secret chats? Every locked chat will be unlocked.')) return;
    setError(''); setBusy(true);
    try { const d = await api('/secret/pin', { method: 'DELETE', body: { pin: current } }); onUserUpdate(d.user); setCurrent(''); setChatLock(null); setDone('Secret chats are off.'); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <SubPanel title="Secret chats" onBack={onBack}>
      <p className="profile-note">Lock a chat with a PIN. A locked chat hides its message preview in your chat list and needs your PIN to open. It’s great if someone borrows your phone.</p>
      <div className="acc-card pad">
        <p className="tool-label">{has ? 'Change your PIN' : 'Create a PIN'}</p>
        {has && <PinField label="Current PIN" value={current} onChange={setCurrent} />}
        <PinField label={has ? 'New PIN (4–6 numbers)' : 'PIN (4–6 numbers)'} value={pin} onChange={setPin} />
        <PinField label="Type it again" value={again} onChange={setAgain} />
        {error && <div className="auth-error">{error}</div>}
        {done && <div className="acc-ok">{done}</div>}
        <button className="btn-primary" disabled={busy || pin.length < 4 || (has && current.length < 4)} onClick={save}>{busy ? 'Saving…' : has ? 'Change PIN' : 'Create PIN'}</button>
        {has && <button className="link-btn center danger" disabled={busy || current.length < 4} onClick={remove}>Turn off secret chats (enter current PIN)</button>}
      </div>
      {has && (
        <div className="acc-card pad">
          <p className="tool-label">Locked chats ({locked.length})</p>
          {locked.length === 0 && <p className="ai-note">None yet. Open a chat, tap ⋮ and choose “Lock chat”.</p>}
          {locked.map((u) => <div key={u._id} className="acc-row"><Avatar user={u} size={36} /><div className="acc-row-body"><strong>🔒 {u.name}</strong></div></div>)}
        </div>
      )}
    </SubPanel>
  );
}

// ---------- PIN dialogs used inside the chat screen ----------
export function UnlockDialog({ chat, onUnlocked, onClose }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try { const d = await api('/secret/unlock', { method: 'POST', body: { pin } }); setChatLock(d.token); onUnlocked(chat); }
    catch (err) { setError(err.message); setPin(''); setBusy(false); }
  };
  return (
    <Modal title="🔒 Secret chat" onClose={onClose} className="pin-dialog">
      <p className="otp-sub">Enter your PIN to open <strong>{chat.name}</strong>.</p>
      <form onSubmit={go}>
        <PinField label="PIN" value={pin} onChange={setPin} autoFocus />
        {error && <div className="auth-error">{error}</div>}
        <button className="btn-primary" disabled={busy || pin.length < 4}>{busy ? 'Checking…' : 'Open chat'}</button>
      </form>
    </Modal>
  );
}

export function SetPinDialog({ onDone, onClose }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault();
    if (pin !== again) return setError('The two PINs don’t match.');
    setBusy(true); setError('');
    try { const d = await api('/secret/pin', { method: 'POST', body: { pin } }); onDone(d.user, d.token); }
    catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal title="🔒 Create a secret-chat PIN" onClose={onClose} className="pin-dialog">
      <p className="otp-sub">Choose 4–6 numbers. You’ll need it to open locked chats, so don’t forget it.</p>
      <form onSubmit={go}>
        <PinField label="PIN" value={pin} onChange={setPin} autoFocus />
        <PinField label="Type it again" value={again} onChange={setAgain} />
        {error && <div className="auth-error">{error}</div>}
        <button className="btn-primary" disabled={busy || pin.length < 4}>{busy ? 'Saving…' : 'Create PIN and lock chat'}</button>
      </form>
    </Modal>
  );
}

