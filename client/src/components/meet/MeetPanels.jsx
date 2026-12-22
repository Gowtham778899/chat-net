// Side panels of the meeting room: People (with waiting room and host controls),
// Chat, Polls, Breakout rooms and Host settings.
// Each one talks to the server through socket events handled in server/src/meet.js.
// Styles: styles/meet.css (.mt-side…)
import { useEffect, useRef, useState } from 'react';
import Avatar from '../Avatar';
import { api } from '../../api';

// Small helper: run a host action and show the error, if any
const hostDo = (socket, toast) => (action, target, value) =>
  socket.emit('meet:host', { action, target, value }, (r) => r?.error && toast(r.error));

const roleLabel = { host: 'Host', cohost: 'Co-host' };

// ---------------- People ----------------
export function PeoplePanel({ socket, state, me, toast }) {
  const host = hostDo(socket, toast);
  const amManager = me?.role === 'host' || me?.role === 'cohost';
  const amHost = me?.role === 'host';
  const [menuFor, setMenuFor] = useState(null);
  const people = [...state.people].sort((a, b) => (b.hand - a.hand) || ((a.handAt || 0) - (b.handAt || 0)) || (a.joinedAt - b.joinedAt));
  const roomName = (id) => state.breakouts.rooms.find((r) => r.id === id)?.name;

  return (
    <div className="mt-side-body">
      {amManager && state.waiting.length > 0 && (
        <section className="mt-wait">
          <div className="mt-sec-head"><strong>Waiting room ({state.waiting.length})</strong><button onClick={() => host('admitAll')}>Admit all</button></div>
          {state.waiting.map((w) => (
            <div key={w.sid} className="mt-person">
              <Avatar user={{ _id: w.userId, name: w.name, avatarColor: w.avatarColor, avatarUrl: w.avatarUrl }} size={34} />
              <span className="mt-person-name">{w.name}</span>
              <button className="mt-small primary" onClick={() => host('admit', w.sid)}>Admit</button>
              <button className="mt-small" onClick={() => host('deny', w.sid)}>Deny</button>
            </div>
          ))}
        </section>
      )}

      <div className="mt-sec-head"><strong>In the meeting ({state.people.length})</strong>
        {amManager && <span className="mt-row-gap"><button onClick={() => host('muteAll')}>Mute all</button>{state.people.some((p) => p.hand) && <button onClick={() => host('lowerAll')}>Lower hands</button>}</span>}
      </div>
      {people.map((p) => (
        <div key={p.sid} className="mt-person">
          <Avatar user={{ _id: p.userId, name: p.name, avatarColor: p.avatarColor, avatarUrl: p.avatarUrl }} size={34} />
          <span className="mt-person-name">
            {p.name}{p.sid === me?.sid ? ' (you)' : ''}
            <small>{[roleLabel[p.role], p.breakout && roomName(p.breakout), p.recording && '● Recording', p.screen && 'Sharing screen'].filter(Boolean).join(' · ')}</small>
          </span>
          {p.hand && <span className="mt-ic" title="Hand raised">✋</span>}
          <span className="mt-ic" title={p.mic ? 'Mic on' : 'Muted'}>{p.mic ? '🎙️' : '🔇'}</span>
          <span className="mt-ic" title={p.cam ? 'Camera on' : 'Camera off'}>{p.cam ? '📷' : '🚫'}</span>
          {amManager && p.sid !== me?.sid && (
            <span className="mt-more">
              <button className="mt-small" aria-label={`More for ${p.name}`} onClick={() => setMenuFor(menuFor === p.sid ? null : p.sid)}>•••</button>
              {menuFor === p.sid && (
                <div className="mt-menu" role="menu" onClick={() => setMenuFor(null)}>
                  {p.mic ? <button onClick={() => host('mute', p.sid)}>Mute</button> : <button onClick={() => host('askUnmute', p.sid)}>Ask to unmute</button>}
                  {p.cam && <button onClick={() => host('stopVideo', p.sid)}>Stop video</button>}
                  {p.screen && <button onClick={() => host('stopShare', p.sid)}>Stop screen share</button>}
                  {p.hand && <button onClick={() => host('lowerHand', p.sid)}>Lower hand</button>}
                  {amHost && p.role !== 'host' && <button onClick={() => host('cohost', p.sid, p.role !== 'cohost')}>{p.role === 'cohost' ? 'Remove co-host' : 'Make co-host'}</button>}
                  {p.role !== 'host' && (amHost || p.role === 'guest') && <button className="danger" onClick={() => confirm(`Remove ${p.name} from the meeting? They won't be able to join again.`) && host('remove', p.sid)}>Remove</button>}
                </div>
              )}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- Chat ----------------
export function ChatPanel({ socket, state, me, chat }) {
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const list = useRef(null);
  useEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [chat.length]);
  const others = state.people.filter((p) => p.sid !== me?.sid && p.breakout === me?.breakout);
  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    socket.emit('meet:chat', { text, to: to || undefined });
    setText('');
  };
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <div className="mt-side-body mt-chat">
      <div className="mt-chat-list" ref={list}>
        {chat.length === 0 && <p className="mt-empty">Messages here are seen by people in this meeting and disappear when it ends.</p>}
        {chat.map((c) => (
          <div key={c.id} className={`mt-msg ${c.from.sid === me?.sid ? 'mine' : ''} ${c.to ? 'private' : ''}`}>
            <small>{c.from.sid === me?.sid ? 'You' : c.from.name}{c.to ? ` → ${c.to === me?.sid ? 'you' : c.toName} (private)` : ''} · {time(c.at)}</small>
            <p>{c.text}</p>
          </div>
        ))}
      </div>
      <form className="mt-chat-form" onSubmit={send}>
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Send to">
          <option value="">To: Everyone</option>
          {others.map((p) => <option key={p.sid} value={p.sid}>To: {p.name} (private)</option>)}
        </select>
        <div className="mt-chat-row">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" maxLength={1000} aria-label="Message" />
          <button className="mt-small primary" disabled={!text.trim()}>Send</button>
        </div>
      </form>
    </div>
  );
}

// ---------------- Polls ----------------
export function PollsPanel({ socket, state, me, toast }) {
  const amManager = me?.role === 'host' || me?.role === 'cohost';
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const poll = (body) => socket.emit('meet:poll', body, (r) => r?.error && toast(r.error));
  const create = (e) => {
    e.preventDefault();
    poll({ action: 'create', question: q, options: opts });
    setQ(''); setOpts(['', '']);
  };
  return (
    <div className="mt-side-body">
      {amManager && (
        <form className="mt-poll-new" onSubmit={create}>
          <strong>New poll</strong>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Question" maxLength={200} aria-label="Poll question" />
          {opts.map((o, i) => (
            <input key={i} value={o} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} maxLength={80} aria-label={`Option ${i + 1}`} />
          ))}
          <div className="mt-row-gap">
            {opts.length < 6 && <button type="button" className="mt-small" onClick={() => setOpts([...opts, ''])}>+ Option</button>}
            <button className="mt-small primary" disabled={!q.trim() || opts.filter((o) => o.trim()).length < 2}>Launch poll</button>
          </div>
        </form>
      )}
      {state.polls.length === 0 && <p className="mt-empty">{amManager ? 'Polls you launch show up here for everyone.' : 'No polls yet.'}</p>}
      {[...state.polls].reverse().map((pl) => (
        <div key={pl.id} className="mt-poll">
          <strong>{pl.question}</strong>
          <small>{pl.open ? 'Open' : pl.shared ? 'Results shared' : 'Closed'} · {pl.total} vote{pl.total === 1 ? '' : 's'}</small>
          {pl.options.map((o, i) => {
            const pct = pl.counts && pl.total ? Math.round((pl.counts[i] / pl.total) * 100) : null;
            return (
              <button key={i} className={`mt-poll-opt ${pl.myVote === i ? 'mine' : ''}`} disabled={!pl.open} onClick={() => poll({ action: 'vote', id: pl.id, index: i })}>
                {pct !== null && <span className="mt-poll-bar" style={{ width: `${pct}%` }} />}
                <span>{o}</span>{pct !== null && <b>{pct}%</b>}
              </button>
            );
          })}
          {amManager && (
            <div className="mt-row-gap">
              {pl.open && <button className="mt-small" onClick={() => poll({ action: 'end', id: pl.id })}>End poll</button>}
              {!pl.shared && <button className="mt-small" onClick={() => poll({ action: 'share', id: pl.id })}>Share results</button>}
              <button className="mt-small" onClick={() => poll({ action: 'delete', id: pl.id })}>Delete</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- Breakout rooms (host / co-host) ----------------
export function BreakoutPanel({ socket, state, me, toast }) {
  const host = hostDo(socket, toast);
  const [count, setCount] = useState(2);
  const [mode, setMode] = useState('auto');
  const [msg, setMsg] = useState('');
  const b = state.breakouts;
  return (
    <div className="mt-side-body">
      <div className="mt-poll-new">
        <strong>Create rooms</strong>
        <div className="mt-row-gap">
          <label className="mt-inline">Rooms <input type="number" min={1} max={10} value={count} onChange={(e) => setCount(e.target.value)} /></label>
          <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="How to assign people">
            <option value="auto">Assign automatically</option><option value="manual">Assign by hand</option>
          </select>
        </div>
        <button className="mt-small primary" disabled={b.open} onClick={() => host('breakoutSetup', null, { count, mode })}>{b.rooms.length ? 'Recreate rooms' : 'Create rooms'}</button>
      </div>
      {b.rooms.length > 0 && (
        <>
          <div className="mt-sec-head"><strong>{b.open ? 'Rooms are open' : 'Rooms are ready'}</strong>
            {b.open ? <button onClick={() => host('breakoutClose')}>Close all rooms</button> : <button className="primary" onClick={() => host('breakoutOpen')}>Open rooms</button>}
          </div>
          {state.people.filter((p) => p.role === 'guest').map((p) => (
            <div key={p.sid} className="mt-person">
              <span className="mt-person-name">{p.name}</span>
              <select value={(b.open ? p.breakout : p.assign) || ''} onChange={(e) => host('breakoutAssign', p.sid, e.target.value || null)} aria-label={`Room for ${p.name}`}>
                <option value="">Main room</option>
                {b.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          ))}
          {b.open && (
            <>
              <div className="mt-sec-head"><strong>Visit a room</strong></div>
              <div className="mt-row-gap wrap">
                <button className={`mt-small ${!me?.breakout ? 'primary' : ''}`} onClick={() => host('breakoutJoin', null, null)}>Main room</button>
                {b.rooms.map((r) => <button key={r.id} className={`mt-small ${me?.breakout === r.id ? 'primary' : ''}`} onClick={() => host('breakoutJoin', null, r.id)}>{r.name} ({state.people.filter((p) => p.breakout === r.id).length})</button>)}
              </div>
              <form className="mt-chat-row" onSubmit={(e) => { e.preventDefault(); if (msg.trim()) { host('broadcast', null, msg); setMsg(''); } }}>
                <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Message to all rooms" maxLength={300} aria-label="Message to all rooms" />
                <button className="mt-small primary">Send</button>
              </form>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ---------------- Host settings ----------------
export function SettingsPanel({ socket, state, me, toast, captionsOk }) {
  const host = hostDo(socket, toast);
  const Toggle = ({ label, hint, on, action }) => (
    <label className="mt-toggle">
      <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
      <input type="checkbox" checked={!!on} onChange={(e) => host(action, null, e.target.checked)} />
    </label>
  );
  return (
    <div className="mt-side-body">
      <Toggle label="Lock meeting" hint="Nobody new can join" on={state.locked} action="lock" />
      <Toggle label="Waiting room" hint="You let each person in" on={state.waitingRoom} action="waitingRoom" />
      <Toggle label="Let people unmute themselves" on={state.allowUnmute} action="allowUnmute" />
      <Toggle label="Live captions for everyone" hint={captionsOk ? 'Uses the browser’s speech recognition (Chrome, Edge)' : 'Your browser can’t make captions; others on Chrome can'} on={state.captions} action="captions" />
      <label className="mt-toggle">
        <span><strong>Who can share their screen</strong></span>
        <select value={state.allowShare} onChange={(e) => host('allowShare', null, e.target.value)}><option value="all">Everyone</option><option value="host">Only hosts</option></select>
      </label>
      <label className="mt-toggle">
        <span><strong>Chat</strong></span>
        <select value={state.allowChat} onChange={(e) => host('allowChat', null, e.target.value)}><option value="all">Everyone can chat</option><option value="host">Only with hosts</option><option value="off">Off</option></select>
      </label>
      {me?.role === 'host' && (
        <button className="mt-end-all" onClick={() => confirm('End the meeting for everyone?') && host('end')}>End meeting for all</button>
      )}
    </div>
  );
}

// ---------------- Invite by email (host / co-host) ----------------
// Used in the meeting's Invite dialog and in the Meet tab. The server greets
// people with an account by name, and sends sign-up steps to everyone else.
export function EmailInviteForm({ code, onSent }) {
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { ok, text }
  const send = async (e) => {
    e.preventDefault();
    setBusy(true); setNote(null);
    try {
      const d = await api(`/meet/${code}/email`, { method: 'POST', body: { emails } });
      const ok = d.sent.length;
      setNote({ ok: !d.failed.length, text: `${ok ? `Invite sent to ${ok} email${ok === 1 ? '' : 's'}.` : ''}${d.failed.length ? ` Couldn’t send to ${d.failed.join(', ')}.` : ''}`.trim() });
      if (ok) { setEmails(d.failed.join(', ')); onSent?.(ok); }
    } catch (err) { setNote({ ok: false, text: err.message }); }
    finally { setBusy(false); }
  };
  return (
    <form className="mt-email" onSubmit={send}>
      <label htmlFor={`mt-email-${code}`}>Invite by email</label>
      <textarea id={`mt-email-${code}`} rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="friend@gmail.com, teammate@college.edu" />
      <small>They get the meeting ID, passcode and a join link. People without a Chat Net account also get the steps to sign up.</small>
      {note && <p className={note.ok ? 'mt-ok' : 'mt-error'} role="status">{note.text}</p>}
      <button className="btn-primary small" disabled={busy || !emails.trim()}>{busy ? 'Sending…' : 'Send invites'}</button>
    </form>
  );
}
