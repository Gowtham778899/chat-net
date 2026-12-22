// Meet tab in the sidebar: start an instant meeting, join with a code or link,
// schedule one, and see your upcoming and recent meetings.
// The meeting room itself is meet/MeetRoom.jsx. Server: server/src/routes/meet.js
// Styles: .mp-* in styles/meet.css
import { useEffect, useState } from 'react';
import { api } from '../api';
import Modal from './Modal';
import { BackIcon } from './Icons';
import { inviteText, parseJoin } from './meet/meetTools';
import { EmailInviteForm } from './meet/MeetPanels';

const when = (d) => new Date(d).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
// <input type="datetime-local"> value for "in one hour, on the hour"
const nextHour = () => { const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0); return new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16); };

export default function MeetPanel({ me, conversations, onClose, onJoin }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // join | schedule | { email: meeting }
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const load = () => api('/meet').then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const flash = (t) => { setToast(t); setTimeout(() => setToast(''), 3000); };

  const startNow = async () => {
    setBusy(true);
    try { const d = await api('/meet', { method: 'POST', body: { title: `${me.name.split(' ')[0]}'s meeting` } }); onJoin(d.meeting.code); load(); }
    catch (e) { alert(e.message); } finally { setBusy(false); }
  };
  const copy = async (m) => {
    const text = inviteText({ title: m.title, code: m.code, passcode: m.passcode, startsAt: m.startsAt, host: m.host?.name });
    try { await navigator.clipboard.writeText(text); flash('Invite copied'); } catch { prompt('Copy this invite:', text); }
  };
  const cancel = async (m) => {
    if (!confirm(`Cancel “${m.title}”? Everyone with the link will see it was cancelled.`)) return;
    try { await api(`/meet/${m.code}`, { method: 'DELETE' }); load(); } catch (e) { alert(e.message); }
  };

  const Item = ({ m, past }) => (
    <div className="mp-item">
      <div className="mp-item-top">
        <strong>{m.title}</strong>
        {m.live && <span className="mp-live">● Live · {m.people}</span>}
      </div>
      <small>{m.startsAt ? when(m.startsAt) : past ? 'Instant meeting' : 'Instant meeting · ready now'} · {m.isHost ? 'You host' : `Host: ${m.host?.name || '—'}`}</small>
      <small>Code {m.code}{m.passcode ? ` · Passcode ${m.passcode}` : m.hasPasscode ? ' · passcode needed' : ''}</small>
      {!past && (
        <div className="mp-actions">
          <button className="btn-primary small" onClick={() => onJoin(m.code)}>{m.isHost && !m.live ? 'Start' : 'Join'}</button>
          <button className="btn-primary small light" onClick={() => copy(m)}>Copy invite</button>
          {(m.isHost || m.isCohost) && <button className="btn-primary small light" onClick={() => setDialog({ email: m })}>Email invite</button>}
          {m.isHost && <button className="link-btn" onClick={() => cancel(m)}>Cancel</button>}
        </div>
      )}
    </div>
  );

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Meet</h2>
      </div>
      <div className="list mp">
        <div className="mp-tiles">
          <button className="mp-tile coral" onClick={startNow} disabled={busy}><span aria-hidden="true">📹</span><strong>New meeting</strong><small>Start now</small></button>
          <button className="mp-tile" onClick={() => setDialog('join')}><span aria-hidden="true">➕</span><strong>Join</strong><small>Code or link</small></button>
          <button className="mp-tile" onClick={() => setDialog('schedule')}><span aria-hidden="true">📅</span><strong>Schedule</strong><small>Pick a time</small></button>
        </div>
        <p className="mp-note">Video, screen share, chat, polls, whiteboard and breakout rooms for up to 12 people. You can also start one from a chat: 📎 → Meeting.</p>

        {error && <p className="empty-note">{error}</p>}
        {!data && !error && <p className="empty-note">Loading meetings…</p>}
        {data && (
          <>
            <h3 className="mp-head">Upcoming</h3>
            {data.upcoming.length === 0 ? <p className="empty-note">No upcoming meetings.</p> : data.upcoming.map((m) => <Item key={m._id} m={m} />)}
            {data.recent.length > 0 && <h3 className="mp-head">Recent</h3>}
            {data.recent.map((m) => <Item key={m._id} m={m} past />)}
          </>
        )}
      </div>
      {toast && <div className="app-toast" role="status">{toast}</div>}
      {dialog === 'join' && <JoinDialog onClose={() => setDialog(null)} onJoin={(code, pwd) => { setDialog(null); if (pwd) history.replaceState(null, '', `/meet/${code}?pwd=${pwd}`); onJoin(code); }} />}
      {dialog?.email && (
        <Modal title={`Invite to “${dialog.email.title}”`} onClose={() => setDialog(null)}>
          <EmailInviteForm code={dialog.email.code} onSent={() => flash('Invites sent')} />
        </Modal>
      )}
      {dialog === 'schedule' && <ScheduleMeetDialog conversations={conversations} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); flash('Meeting scheduled'); }} />}
    </div>
  );
}

// Join with a code ("abc-defg-hij") or a pasted link
function JoinDialog({ onClose, onJoin }) {
  const [v, setV] = useState('');
  const parsed = parseJoin(v);
  return (
    <Modal title="Join a meeting" onClose={onClose}>
      <form className="auth-form" onSubmit={(e) => { e.preventDefault(); if (parsed) onJoin(parsed.code, parsed.passcode); }}>
        <label>Meeting code or link<input value={v} onChange={(e) => setV(e.target.value)} placeholder="abc-defg-hij" autoFocus /></label>
        <button className="btn-primary" disabled={!parsed}>Continue</button>
      </form>
    </Modal>
  );
}

// Schedule: title, time, length, passcode, waiting room, optional chat to post the invite card in
function ScheduleMeetDialog({ conversations, onClose, onDone }) {
  const [title, setTitle] = useState('');
  const [at, setAt] = useState(nextHour());
  const [duration, setDuration] = useState(60);
  const [usePass, setUsePass] = useState(true);
  const [waiting, setWaiting] = useState(true);
  const [chat, setChat] = useState('');
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    const c = conversations.find((x) => x.user._id === chat)?.user;
    try {
      const d = await api('/meet', { method: 'POST', body: { title: title || 'Meeting', startsAt: new Date(at).toISOString(), durationMin: duration, passcode: usePass, waitingRoom: waiting, ...(c ? (c.isGroup ? { group: c._id } : { to: c._id }) : {}) } });
      // Then email the invites (the meeting is already saved even if this fails)
      if (emails.trim()) {
        try {
          const r = await api(`/meet/${d.meeting.code}/email`, { method: 'POST', body: { emails } });
          if (r.failed.length) alert(`Meeting scheduled, but these emails couldn’t be sent: ${r.failed.join(', ')}`);
        } catch (err) { alert(`Meeting scheduled, but the email invites failed: ${err.message}`); }
      }
      onDone();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Schedule a meeting" onClose={onClose}>
      <form className="auth-form" onSubmit={submit}>
        <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Team sync" maxLength={100} /></label>
        <label>Date and time<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required /></label>
        <label>Length
          <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            {[15, 30, 45, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`}</option>)}
          </select>
        </label>
        <label className="mp-check"><input type="checkbox" checked={usePass} onChange={(e) => setUsePass(e.target.checked)} /> Require a passcode</label>
        <label className="mp-check"><input type="checkbox" checked={waiting} onChange={(e) => setWaiting(e.target.checked)} /> Waiting room (you let people in)</label>
        <label>Send the invite to a chat (optional)
          <select value={chat} onChange={(e) => setChat(e.target.value)}>
            <option value="">Don’t send</option>
            {conversations.map((c) => <option key={c.user._id} value={c.user._id}>{c.user.isGroup ? '👥 ' : ''}{c.user.name}</option>)}
          </select>
        </label>
        <label>Invite by email (optional)
          <textarea rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="friend@gmail.com, teammate@college.edu" />
        </label>
        {error && <p className="mt-error" role="alert">{error}</p>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Scheduling…' : 'Schedule'}</button>
      </form>
    </Modal>
  );
}
