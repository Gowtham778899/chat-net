import { useEffect, useState } from 'react';
import { SubPanel } from './AccountPanels';
import Modal from './Modal';
import { api, openSidebar } from '../api';
import { whenText } from '../utils';

export const isPremium = (u) => !!u?.plan?.active;

export function PremiumBadge({ small }) {
  return <span className={`pm-badge ${small ? 'small' : ''}`} title="Chat Net Premium">✨{small ? '' : ' Premium'}</span>;
}

// What you get (shown on the Premium page and in the upgrade sheet)
export const PERKS = [
  ['🤖', 'Study Buddy unlimited', 'Ask doubts any time, with photos of questions (free: 5 a day)'],
  ['🧠', 'Quizzes & flashcards', 'From notes, chats, photos, PDFs and lectures (free: 1 a day)'],
  ['🎙️', 'Lecture notes & transcripts', 'Recordings and voice notes → text + key points'],
  ['🎥', 'Host study rooms', 'Group video with a shared Pomodoro timer (friends join free)'],
  ['📄', 'Send documents', 'PDF, Word, PPT, Excel up to 25 MB'],
  ['📅', 'Unlimited homework tracker', 'Deadlines, exams and reminders (free: 10 open tasks)'],
  ['🎤', '30-minute voice notes', 'Free: 5 minutes'],
  ['🖨️', 'Export chats to PDF', 'Save class groups and notes'],
  ['🎨', 'Glass themes + ✨ badge', 'Six colour themes for the whole app'],
];

export const THEMES = [
  ['default', 'Peach', ['#f0c38e', '#f1aa9b', '#6b5fb5']],
  ['aurora', 'Aurora', ['#5eead4', '#a78bfa', '#38bdf8']],
  ['ocean', 'Ocean', ['#38bdf8', '#2563eb', '#22d3ee']],
  ['forest', 'Forest', ['#86efac', '#14b8a6', '#4d7c0f']],
  ['sunset', 'Sunset', ['#fb923c', '#f43f5e', '#facc15']],
  ['midnight', 'Midnight', ['#818cf8', '#1e1b4b', '#c084fc']],
];

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme && theme !== 'default' ? theme : '';
}

// Shown whenever a free user hits a Premium feature or a daily limit
export function UpgradeSheet({ info, onClose }) {
  return (
    <Modal title="✨ Chat Net Premium" onClose={onClose} className="pm-sheet">
      <p className="pm-why">{info?.error || 'This is a Premium feature.'}</p>
      <ul className="pm-perks compact">
        {PERKS.slice(0, 5).map(([ic, t]) => <li key={t}><span>{ic}</span>{t}</li>)}
      </ul>
      <div className="pm-price-line"><b>₹9</b>/month <span>or</span> <b>₹99</b>/year</div>
      <button className="btn-primary" onClick={() => { onClose(); openSidebar('profile', 'premium'); }}>See Premium</button>
      <button className="link-btn center" onClick={onClose}>Not now</button>
    </Modal>
  );
}

function Meter({ label, used, limit }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 100;
  return (
    <div className="pm-meter">
      <span>{label}</span>
      <i><b style={{ width: `${pct}%` }} /></i>
      <small>{limit ? `${used} / ${limit} today` : 'Premium only'}</small>
    </div>
  );
}

// Profile → Chat Net Premium
export function PremiumPanel({ me, onBack, onUserUpdate }) {
  const [data, setData] = useState(null);
  const [plan, setPlan] = useState('yearly');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api('/premium').then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [me.plan?.active, me.plan?.until]);
  const active = isPremium(me);
  const pending = data?.request?.status === 'pending' ? data.request : null;
  const send = async () => {
    setBusy(true); setError('');
    try { await api('/premium/request', { method: 'POST', body: { plan, reference, note } }); setReference(''); setNote(''); await load(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const cancel = async () => { setBusy(true); try { await api('/premium/request', { method: 'DELETE' }); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const setTheme = async (theme) => {
    setError('');
    try { const d = await api('/premium/theme', { method: 'PUT', body: { theme } }); onUserUpdate(d.user); applyTheme(d.user.theme); }
    catch (e) { if (!e.upgrade) setError(e.message); }
  };
  const u = data?.usage;

  return (
    <SubPanel title="Chat Net Premium" onBack={onBack}>
      <div className={`pm-hero ${active ? 'on' : ''}`}>
        <div className="pm-hero-glow" />
        <span className="pm-hero-ic">✨</span>
        <h3>{active ? 'You’re Premium' : 'Study smarter with Premium'}</h3>
        <p>{active ? `${me.plan.plan === 'yearly' ? 'Yearly' : me.plan.plan === 'gift' ? 'Gift' : 'Monthly'} plan · active until ${whenText(me.plan.until)}` : 'Unlimited Study Buddy, quizzes, lecture notes, study rooms and more.'}</p>
      </div>

      {u && (
        <div className="acc-card pad">
          <p className="tool-label">Today</p>
          <Meter label="🤖 Study Buddy" {...u.studyAI} />
          <Meter label="🧠 Quizzes" {...u.quizzes} />
          <Meter label="🎙️ Transcripts" {...u.transcripts} />
        </div>
      )}

      <div className="acc-card pad">
        <p className="tool-label">{active ? 'Your Premium perks' : 'What you get'}</p>
        <ul className="pm-perks">
          {PERKS.map(([ic, t, d]) => <li key={t}><span>{ic}</span><div><strong>{t}</strong><small>{d}</small></div></li>)}
        </ul>
      </div>

      {active ? (
        <div className="acc-card pad">
          <p className="tool-label">Theme</p>
          <div className="pm-themes">
            {THEMES.map(([id, label, c]) => (
              <button key={id} className={(me.theme || 'default') === id ? 'on' : ''} onClick={() => setTheme(id)}>
                <i style={{ background: `radial-gradient(circle at 30% 30%, ${c[0]}, transparent 60%), radial-gradient(circle at 75% 70%, ${c[1]}, transparent 60%), ${c[2]}` }} />
                {label}
              </button>
            ))}
          </div>
          {pending ? null : <p className="ai-note">Want to extend? Send another request below any time; it’s added to your current end date.</p>}
        </div>
      ) : null}

      {pending ? (
        <div className="acc-card pad pm-pending">
          <strong>⏳ Request sent</strong>
          <span>{pending.plan === 'yearly' ? 'Yearly · ₹99' : 'Monthly · ₹9'}{pending.reference ? ` · Ref: ${pending.reference}` : ''}</span>
          <small>The Chat Net team will activate it soon. You’ll see it here right away.</small>
          <button className="link-btn center danger" disabled={busy} onClick={cancel}>Cancel request</button>
        </div>
      ) : (
        <div className="acc-card pad">
          <p className="tool-label">{active ? 'Extend Premium' : 'Choose a plan'}</p>
          <div className="pm-plans">
            <button className={plan === 'monthly' ? 'on' : ''} onClick={() => setPlan('monthly')}><b>₹9</b><span>per month</span></button>
            <button className={plan === 'yearly' ? 'on' : ''} onClick={() => setPlan('yearly')}><em>Save 8%</em><b>₹99</b><span>per year</span></button>
          </div>
          <label className="pad-label">Payment reference (optional)
            <input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="e.g. UPI transaction ID" />
          </label>
          <label className="pad-label">Note (optional)
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Anything the team should know" />
          </label>
          {error && <div className="auth-error">{error}</div>}
          <button className="btn-primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : `Request ${plan === 'yearly' ? 'yearly' : 'monthly'} Premium`}</button>
          <p className="ai-note">Online payments are coming soon. For now the Chat Net team activates Premium after your request.</p>
        </div>
      )}
      {data?.request?.status === 'rejected' && !pending && <p className="profile-note">Your last request wasn’t approved{data.request.reply ? `: “${data.request.reply}”` : '.'}</p>}
    </SubPanel>
  );
}
