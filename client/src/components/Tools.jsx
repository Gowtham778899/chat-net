// Tools you can send in a chat: poll, to-do list, expense split, live location, file.
// Styles: styles/chat-attachments.css
import { useEffect, useState } from 'react';
import Modal from './Modal';
import Avatar from './Avatar';
import { api } from '../api';
import { agoText, rupees, timeOf } from '../utils';

const target = (peer) => (peer.isGroup ? { group: peer._id } : { to: peer._id });
const firstName = (u) => (u?.name || 'Someone').split(' ')[0];

// ===================== Create dialogs =====================

export function PollDialog({ peer, onClose, onCreated }) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (i, v) => setOpts((o) => o.map((x, j) => (j === i ? v : x)));
  const go = async () => {
    setBusy(true); setError('');
    try { const d = await api('/tools/poll', { method: 'POST', body: { ...target(peer), question: q, options: opts, multi } }); onCreated(d.message); onClose(); }
    catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <Modal title="📊 Create poll" onClose={onClose} className="tool-dialog">
      <input value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question…" autoFocus />
      {opts.map((o, i) => <input key={i} value={o} maxLength={80} onChange={(e) => set(i, e.target.value)} placeholder={`Option ${i + 1}`} />)}
      {opts.length < 8 && <button className="link-btn" onClick={() => setOpts((o) => [...o, ''])}>＋ Add option</button>}
      <label className="check-row"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Allow more than one answer</label>
      {error && <div className="auth-error">{error}</div>}
      <button className="btn-primary" disabled={busy || !q.trim() || opts.filter((o) => o.trim()).length < 2} onClick={go}>{busy ? 'Sending…' : 'Send poll'}</button>
    </Modal>
  );
}

export function TodoDialog({ peer, onClose, onCreated }) {
  const [title, setTitle] = useState('');
  const [items, setItems] = useState(['', '', '']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (i, v) => setItems((o) => o.map((x, j) => (j === i ? v : x)));
  const go = async () => {
    setBusy(true); setError('');
    try { const d = await api('/tools/todo', { method: 'POST', body: { ...target(peer), title, items } }); onCreated(d.message); onClose(); }
    catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <Modal title="✅ Shared to-do list" onClose={onClose} className="tool-dialog">
      <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="List title (e.g. Trip packing)" autoFocus />
      {items.map((o, i) => <input key={i} value={o} maxLength={120} onChange={(e) => set(i, e.target.value)} placeholder={`Item ${i + 1}`} />)}
      {items.length < 20 && <button className="link-btn" onClick={() => setItems((o) => [...o, ''])}>＋ Add item</button>}
      <p className="ai-note">Everyone in the chat can tick items and add more.</p>
      {error && <div className="auth-error">{error}</div>}
      <button className="btn-primary" disabled={busy || !title.trim() || !items.some((o) => o.trim())} onClick={go}>{busy ? 'Sending…' : 'Send list'}</button>
    </Modal>
  );
}

export function ExpenseDialog({ peer, me, onClose, onCreated }) {
  const members = peer.isGroup ? peer.members : [me, peer];
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(me._id);
  const [split, setSplit] = useState(() => members.map((u) => u._id));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const total = Math.round(Number(amount) * 100) || 0;
  const each = split.length ? total / split.length : 0;
  const toggle = (id) => setSplit((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const go = async () => {
    setBusy(true); setError('');
    try { const d = await api('/tools/expense', { method: 'POST', body: { ...target(peer), title, amount: Number(amount), paidBy, split } }); onCreated(d.message); onClose(); }
    catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <Modal title="💸 Split an expense" onClose={onClose} className="tool-dialog">
      <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="What was it for? (e.g. Dinner)" autoFocus />
      <input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, '').slice(0, 10))} placeholder="Total amount in ₹" />
      <label className="sched-when">Paid by
        <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
          {members.map((u) => <option key={u._id} value={u._id}>{u._id === me._id ? 'You' : u.name}</option>)}
        </select>
      </label>
      <p className="tool-label">Split between</p>
      <div className="split-list">
        {members.map((u) => (
          <button key={u._id} type="button" className={`split-row ${split.includes(u._id) ? 'on' : ''}`} onClick={() => toggle(u._id)}>
            <Avatar user={u} size={30} />
            <span>{u._id === me._id ? 'You' : u.name}</span>
            <b>{split.includes(u._id) && total ? rupees(Math.round(each)) : ''}</b>
            <i>{split.includes(u._id) ? '✓' : ''}</i>
          </button>
        ))}
      </div>
      {error && <div className="auth-error">{error}</div>}
      <button className="btn-primary" disabled={busy || !title.trim() || !total || !split.length} onClick={go}>{busy ? 'Sending…' : 'Send'}</button>
    </Modal>
  );
}

const WHERE = { 15: '15 minutes', 60: '1 hour', 480: '8 hours' };
export function LocationDialog({ peer, onClose, onStart }) {
  const [minutes, setMinutes] = useState(60);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = () => {
    if (!navigator.geolocation) return setError('Your browser can’t share location.');
    setBusy(true); setError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const d = await api('/tools/location', { method: 'POST', body: { ...target(peer), minutes, lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy } });
          onStart(d.message); onClose();
        } catch (e) { setError(e.message); setBusy(false); }
      },
      (err) => { setError(err.code === 1 ? 'Please allow location access in your browser to share it.' : 'Couldn’t find your location. Try again outside or with GPS on.'); setBusy(false); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }
    );
  };
  return (
    <Modal title="📍 Share live location" onClose={onClose} className="tool-dialog">
      <p className="otp-sub">{peer.isGroup ? `Everyone in ${peer.name}` : peer.name} will see where you are on a map. Sharing stops by itself.</p>
      <div className="chip-row">
        {Object.entries(WHERE).map(([m, label]) => <button key={m} className={Number(m) === minutes ? 'on' : ''} onClick={() => setMinutes(Number(m))}>{label}</button>)}
      </div>
      <p className="ai-note">⚠️ Keep Chat Net open on your phone while sharing: browsers pause location in the background. You can stop any time.</p>
      {error && <div className="auth-error">{error}</div>}
      <button className="btn-primary" disabled={busy} onClick={go}>{busy ? 'Finding you…' : `Share for ${WHERE[minutes]}`}</button>
    </Modal>
  );
}

// Who owes whom
export function BalancesSheet({ peer, me, people, onClose }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    api(`/tools/balances?${peer.isGroup ? 'group' : 'to'}=${peer._id}`).then((d) => alive && setState({ data: d })).catch((e) => alive && setState({ error: e.message }));
    return () => { alive = false; };
  }, [peer._id, peer.isGroup]);
  const nm = (id) => (id === me._id ? 'You' : firstName(people.get(id)));
  return (
    <Modal title="💸 Who owes whom" onClose={onClose} className="tool-dialog">
      {state.loading && <p className="otp-sub">Adding it up…</p>}
      {state.error && <div className="auth-error">{state.error}</div>}
      {state.data && (state.data.transfers.length === 0 ? <p className="empty-note">Everyone is settled up 🎉</p> : (
        <div className="bal-list">
          {state.data.transfers.map((t, i) => (
            <div key={i} className={`bal-row ${t.from === me._id ? 'owe' : t.to === me._id ? 'owed' : ''}`}>
              <span>{nm(t.from)} {t.from === me._id ? 'owe' : 'owes'} {nm(t.to)}</span><b>{rupees(t.amount)}</b>
            </div>
          ))}
          <p className="ai-note">Only counts shares that haven’t been marked paid. The person who paid taps a name on the expense to mark it paid.</p>
        </div>
      ))}
    </Modal>
  );
}

// ===================== Chat bubbles =====================

function PollBody({ m, me, tools }) {
  const { question, options, multi } = m.poll;
  const voters = new Set(options.flatMap((o) => o.votes)).size;
  return (
    <div className="tool-body poll">
      <strong className="tool-title">📊 {question}</strong>
      <small className="tool-sub">{multi ? 'Select one or more' : 'Select one'}</small>
      {options.map((o, i) => {
        const on = o.votes.includes(me._id);
        const pct = voters ? Math.round((o.votes.length / voters) * 100) : 0;
        return (
          <button key={i} type="button" className={`poll-opt ${on ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); tools.vote(m, i); }}>
            <span className="poll-bar" style={{ width: `${pct}%` }} />
            <span className="poll-mark">{on ? '✓' : ''}</span>
            <span className="poll-text">{o.text}</span>
            <b>{o.votes.length}</b>
          </button>
        );
      })}
      <small className="tool-sub">{voters} {voters === 1 ? 'person' : 'people'} voted</small>
    </div>
  );
}

function TodoBody({ m, me, people, tools }) {
  const { title, items } = m.todo;
  const [text, setText] = useState('');
  const done = items.filter((i) => i.done).length;
  const add = (e) => { e.preventDefault(); const t = text.trim(); if (!t) return; tools.addItem(m, t); setText(''); };
  return (
    <div className="tool-body todo">
      <strong className="tool-title">✅ {title}</strong>
      <div className="todo-progress"><span style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} /></div>
      <small className="tool-sub">{done} of {items.length} done</small>
      {items.map((it, i) => (
        <button key={i} type="button" className={`todo-item ${it.done ? 'done' : ''}`} onClick={(e) => { e.stopPropagation(); tools.toggle(m, i); }}>
          <span className="todo-box">{it.done ? '✓' : ''}</span>
          <span className="todo-text">{it.text}</span>
          {it.done && it.by && <small>{it.by === me._id ? 'you' : firstName(people.get(it.by))}</small>}
        </button>
      ))}
      <form className="todo-add" onSubmit={add} onClick={(e) => e.stopPropagation()}>
        <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder="Add an item…" />
        <button type="submit" disabled={!text.trim()} aria-label="Add item">＋</button>
      </form>
    </div>
  );
}

function ExpenseBody({ m, me, people, tools }) {
  const e = m.expense;
  const iPaid = e.paidBy === me._id;
  const nm = (id) => (id === me._id ? 'You' : firstName(people.get(id)));
  const settled = e.shares.filter((s) => s.paid).length;
  return (
    <div className="tool-body expense">
      <strong className="tool-title">💸 {e.title}</strong>
      <div className="exp-total">{rupees(e.amount)}</div>
      <small className="tool-sub">Paid by {nm(e.paidBy)} · split {e.shares.length} {e.shares.length === 1 ? 'way' : 'ways'}</small>
      {e.shares.map((s) => {
        const payer = s.user === e.paidBy;
        const mineUnpaid = s.user === me._id && !s.paid;
        return (
          <div key={s.user} className={`exp-row ${s.paid ? 'paid' : ''} ${mineUnpaid ? 'owe' : ''}`}>
            <span>{nm(s.user)}</span>
            <b>{rupees(s.amount)}</b>
            {payer ? <em>paid</em> : iPaid ? (
              <button type="button" onClick={(ev) => { ev.stopPropagation(); tools.settle(m, s.user); }}>{s.paid ? '✓ Paid · undo' : 'Mark paid'}</button>
            ) : <em>{s.paid ? '✓ paid' : mineUnpaid ? `you owe ${nm(e.paidBy)}` : 'not yet'}</em>}
          </div>
        );
      })}
      <small className="tool-sub">{settled} of {e.shares.length} settled</small>
    </div>
  );
}

function mapUrl(lat, lng) {
  const d = 0.004;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d}%2C${lat - d / 1.6}%2C${lng + d}%2C${lat + d / 1.6}&layer=mapnik&marker=${lat}%2C${lng}`;
}

function LocationBody({ m, mine, tools }) {
  const l = m.location || {};
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(t); }, []);
  // move the map at most every 15 seconds so it doesn't flicker
  const [pos, setPos] = useState({ lat: l.lat, lng: l.lng, at: Date.now() });
  useEffect(() => {
    if (l.lat != null && (pos.lat == null || Date.now() - pos.at > 15000)) setPos({ lat: l.lat, lng: l.lng, at: Date.now() });
  }, [l.lat, l.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = l.ended || (l.expiresAt && new Date(l.expiresAt) <= new Date());
  if (over || pos.lat == null) {
    return <div className="tool-body loc ended"><strong className="tool-title">📍 Live location</strong><small className="tool-sub">Sharing ended{l.expiresAt ? ` · ${timeOf(l.expiresAt)}` : ''}</small></div>;
  }
  return (
    <div className="tool-body loc">
      <strong className="tool-title">📍 Live location</strong>
      <iframe className="loc-map" title="Map" src={mapUrl(pos.lat, pos.lng)} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" />
      <small className="tool-sub">Live until {timeOf(l.expiresAt)} · updated {agoText(l.updatedAt)}</small>
      <div className="loc-actions">
        <a href={`https://www.openstreetmap.org/?mlat=${pos.lat}&mlon=${pos.lng}#map=17/${pos.lat}/${pos.lng}`} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>Open in maps ↗</a>
        {mine && <button type="button" className="danger" onClick={(e) => { e.stopPropagation(); tools.stopLocation(m); }}>Stop sharing</button>}
      </div>
    </div>
  );
}

// ===================== Study / Premium bubbles =====================
const FILE_IC = (mime = '', name = '') => (/pdf/.test(mime) ? '📕' : /word|opendocument\.text|rtf/.test(mime) ? '📘' : /presentation|powerpoint/.test(mime) ? '📙' : /sheet|excel|csv/.test(mime) ? '📗' : /zip/.test(mime) ? '🗜️' : /image/.test(mime) ? '🖼️' : '📄');
export const sizeText = (b = 0) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function FileBody({ m, tools }) {
  const [busy, setBusy] = useState(false);
  const f = m.file || {};
  const ext = (f.name || '').split('.').pop()?.toUpperCase().slice(0, 5);
  return (
    <div className="tool-body file">
      <button type="button" className="file-card" disabled={busy} onClick={async (e) => { e.stopPropagation(); setBusy(true); try { await tools.download(m); } finally { setBusy(false); } }}>
        <span className="file-ic">{FILE_IC(f.mime, f.name)}</span>
        <span className="file-meta"><strong>{f.name}</strong><small>{[ext, sizeText(f.size)].filter(Boolean).join(' · ')}</small></span>
        <span className="file-dl">{busy ? '…' : '⬇'}</span>
      </button>
      {m.text && <span className="text">{m.text}</span>}
    </div>
  );
}
function StudySetBody({ m, tools }) {
  const s = m.studyset || {};
  return (
    <div className="tool-body sset">
      <strong className="tool-title">🧠 {s.title}</strong>
      <small className="tool-sub">{s.questions} questions · {s.cards} flashcards</small>
      <button type="button" className="tool-cta" onClick={(e) => { e.stopPropagation(); tools.openSet(s.id); }}>Practise</button>
    </div>
  );
}
function RoomBody({ m, me, people, tools }) {
  const r = m.room || {};
  const host = r.host === me._id ? 'You' : people.get(r.host)?.name?.split(' ')[0] || 'Someone';
  return (
    <div className={`tool-body room ${r.active ? '' : 'ended'}`}>
      <strong className="tool-title">🎥 {r.name}</strong>
      <small className="tool-sub">{r.active ? `Study room · started by ${host} · up to 6 people` : 'Study room ended'}</small>
      {r.active && <button type="button" className="tool-cta" onClick={(e) => { e.stopPropagation(); tools.joinRoom(r.id); }}>Join room</button>}
    </div>
  );
}

export function ToolBody({ m, me, mine, people, tools }) {
  if (m.type === 'file' && m.file) return <FileBody m={m} tools={tools} />;
  if (m.type === 'studyset' && m.studyset) return <StudySetBody m={m} tools={tools} />;
  if (m.type === 'room' && m.room) return <RoomBody m={m} me={me} people={people} tools={tools} />;
  if (m.type === 'poll' && m.poll) return <PollBody m={m} me={me} tools={tools} />;
  if (m.type === 'todo' && m.todo) return <TodoBody m={m} me={me} people={people} tools={tools} />;
  if (m.type === 'expense' && m.expense) return <ExpenseBody m={m} me={me} people={people} tools={tools} />;
  if (m.type === 'location') return <LocationBody m={m} mine={mine} tools={tools} />;
  return null;
}
