// Schedule a message for later and manage scheduled messages. Styles: styles/chat-attachments.css
import { useEffect, useState } from 'react';
import Modal from './Modal';
import { api } from '../api';
import { whenText } from '../utils';

const pad = (n) => String(n).padStart(2, '0');
export const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function presets() {
  const now = new Date();
  const at = (days, h, m = 0) => { const x = new Date(now); x.setDate(x.getDate() + days); x.setHours(h, m, 0, 0); return x; };
  const list = [['In 1 hour', new Date(now.getTime() + 3600e3)]];
  if (now.getHours() < 21) list.push(['Tonight 9 pm', at(0, 21)]);
  list.push(['Tomorrow 8 am', at(1, 8)], ['Midnight 12:00 am', at(1, 0)]);
  return list;
}

// Write the message now, pick when it goes out
export function ScheduleDialog({ peer, text: initial, onClose, onScheduled }) {
  const [text, setText] = useState(initial || '');
  const [when, setWhen] = useState(() => presets()[0][1]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setError('');
    try {
      await api('/scheduled', { method: 'POST', body: { ...(peer.isGroup ? { group: peer._id } : { to: peer._id }), text, sendAt: when.toISOString() } });
      onScheduled(when);
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <Modal title="⏰ Schedule message" onClose={onClose} className="sched-dialog">
      <p className="otp-sub">To <strong>{peer.name}</strong></p>
      <textarea className="sched-text" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your message…" autoFocus={!initial} />
      <div className="chip-row">
        {presets().map(([label, d]) => <button key={label} className={Math.abs(d - when) < 1000 ? 'on' : ''} onClick={() => setWhen(d)}>{label}</button>)}
      </div>
      <label className="sched-when">Or pick a date and time
        <input type="datetime-local" value={toLocalInput(when)} min={toLocalInput(new Date(Date.now() + 60000))} onChange={(e) => e.target.value && setWhen(new Date(e.target.value))} />
      </label>
      <p className="ai-note">Will be sent <strong>{whenText(when)}</strong>. Keep it as long as you like, you can cancel any time before.</p>
      {error && <div className="auth-error">{error}</div>}
      <button className="btn-primary" disabled={busy || !text.trim()} onClick={go}>{busy ? 'Scheduling…' : 'Schedule'}</button>
    </Modal>
  );
}

// The scheduled messages of this chat
export function ScheduledList({ peer, onClose, onChanged }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // { id, when }
  const load = () => api(`/scheduled?chat=${peer._id}`).then((d) => { setItems(d.scheduled); onChanged?.(d.scheduled.length); }).catch((e) => setError(e.message));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [peer._id]);
  const run = async (fn) => { setError(''); try { await fn(); await load(); } catch (e) { setError(e.message); } };
  return (
    <Modal title="⏰ Scheduled messages" onClose={onClose} className="sched-dialog">
      {!items && !error && <p className="otp-sub">Loading…</p>}
      {items?.length === 0 && <p className="empty-note">Nothing scheduled for {peer.name}.</p>}
      <div className="sched-list">
        {items?.map((j) => (
          <div key={j._id} className="sched-item">
            <p>{j.text}</p>
            <small>{whenText(j.sendAt)}</small>
            {editing?.id === j._id ? (
              <div className="sched-edit">
                <input type="datetime-local" value={toLocalInput(editing.when)} min={toLocalInput(new Date(Date.now() + 60000))} onChange={(e) => e.target.value && setEditing({ id: j._id, when: new Date(e.target.value) })} />
                <button onClick={() => run(async () => { await api(`/scheduled/${j._id}`, { method: 'PATCH', body: { sendAt: editing.when.toISOString() } }); setEditing(null); })}>Save</button>
                <button onClick={() => setEditing(null)}>Cancel</button>
              </div>
            ) : (
              <div className="sched-actions">
                <button onClick={() => run(() => api(`/scheduled/${j._id}/send-now`, { method: 'POST' }))}>Send now</button>
                <button onClick={() => setEditing({ id: j._id, when: new Date(j.sendAt) })}>Change time</button>
                <button className="danger" onClick={() => run(() => api(`/scheduled/${j._id}`, { method: 'DELETE' }))}>Delete</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {error && <div className="auth-error">{error}</div>}
    </Modal>
  );
}
