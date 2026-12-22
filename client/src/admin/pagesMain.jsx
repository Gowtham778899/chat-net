import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from '../components/Avatar';
import { fileUrl } from '../api';
import { adminApi, fmtAgo, fmtDate, fmtHours } from './adminApi';
import { AiScanCard, Badge, Bars, Empty, KIND_TONE, Pager, SEV_TONE, Stat, UserChip } from './ui';

function useLoad(fn, deps) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    setError('');
    return fn().then(setData).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload, setData };
}
export { useLoad };

// ---------------- Dashboard ----------------
export function Dashboard({ go, live }) {
  const { data, error, reload } = useLoad(() => adminApi('/stats'), []);
  useEffect(() => { const t = setInterval(reload, 60000); return () => clearInterval(t); }, [reload]);
  const online = useLoad(() => adminApi('/online'), [live?.online]);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return <Empty>Loading…</Empty>;
  const t = data.totals;
  return (
    <div className="adm-page">
      <div className="adm-stats">
        <Stat label="Online now" value={live?.online ?? t.onlineNow} tone="green" hint={`${live?.connected ?? t.connected} with app open`} onClick={() => go('/users?filter=online')} />
        <Stat label="Total users" value={t.users} hint={`+${t.newToday} today · +${t.new7} this week`} onClick={() => go('/users')} />
        <Stat label="Messages today" value={t.msgsToday} hint={`${t.msgs7} this week`} />
        <Stat label="Calls today" value={t.callsToday} />
        <Stat label="Open flags" value={t.openFlags} tone={t.highFlags ? 'red' : ''} hint={t.highFlags ? `${t.highFlags} high risk` : 'auto-detected'} onClick={() => go('/flags')} />
        <Stat label="Open reports" value={t.openReports} tone={t.openReports ? 'orange' : ''} onClick={() => go('/reports')} />
        <Stat label="Open tickets" value={t.openTickets} onClick={() => go('/tickets')} />
        <Stat label="Banned" value={t.banned} onClick={() => go('/users?filter=banned')} />
      </div>
      <div className="adm-grid2">
        <Bars data={data.daily} field="messages" label="Messages · last 14 days" />
        <Bars data={data.daily} field="hours" label="Hours online (all users) · 14 days" color="#f1aa9b" format={(v) => `${(+v).toFixed(1)}h`} />
        <Bars data={data.daily} field="signups" label="New accounts · 14 days" color="#b9b3e6" />
        <Bars data={data.daily} field="activeUsers" label="Active users per day · 14 days" color="#8fd3ff" />
      </div>
      <div className="adm-grid2">
        <div className="adm-card">
          <h3>Online right now</h3>
          {!online.data ? <Empty>Loading…</Empty> : online.data.users.length === 0 ? <Empty>Nobody is online.</Empty> : (
            <div className="adm-list">{online.data.users.map((u) => <div key={u._id} className="adm-row"><UserChip user={u} onOpen={(id) => go(`/users/${id}`)} /><span className="adm-muted">{fmtHours(u.todaySeconds)} today</span></div>)}</div>
          )}
        </div>
        <div className="adm-card">
          <h3>Most active this week</h3>
          {data.topSenders.length === 0 ? <Empty>No messages yet.</Empty> : (
            <div className="adm-list">{data.topSenders.map((s) => <div key={s.user._id} className="adm-row"><UserChip user={s.user} onOpen={(id) => go(`/users/${id}`)} /><strong>{s.messages} msgs</strong></div>)}</div>
          )}
          <h3 style={{ marginTop: 18 }}>Flags this week</h3>
          <div className="adm-tags">{Object.keys(data.flagKinds).length === 0 ? <span className="adm-muted">None 🎉</span> : Object.entries(data.flagKinds).map(([k, n]) => <Badge key={k} tone={KIND_TONE[k]}>{k}: {n}</Badge>)}</div>
        </div>
      </div>
    </div>
  );
}

// ---------------- Users ----------------
// Create a user account for someone (admins and owners). Server: POST /users in admin/routes.js.
// Username and password are optional (made automatically). The person gets a welcome email
// with their login details.
function CreateUser({ toast, onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', email: '', username: '', password: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const d = await adminApi('/users', { method: 'POST', body: form });
      alert(`Account created for ${d.user.name}.\n\nEmail: ${d.user.email}\nUsername: @${d.user.username}\nPassword: ${d.password}\n\n${d.emailed ? 'These details were emailed to them.' : "The email didn't send. Give them these details privately."}`);
      onCreated(d.user);
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  return (
    <form className="adm-card adm-form" onSubmit={submit}>
      <h3>Create a user account</h3>
      <p className="adm-muted">The person gets an email with their email, username and password, plus steps to log in and set their own password. Leave username or password empty to make them automatically.</p>
      <div className="adm-form-grid">
        <label>Name<input value={form.name} onChange={set('name')} maxLength={40} required /></label>
        <label>Email<input type="email" value={form.email} onChange={set('email')} required /></label>
        <label>Username (optional)<input value={form.username} onChange={set('username')} placeholder="made from the email" maxLength={20} /></label>
        <label>Password (optional)<input value={form.password} onChange={set('password')} placeholder="8+ chars, a letter and a number" /></label>
      </div>
      <div className="adm-actions row">
        <button className="adm-btn" disabled={busy}>{busy ? 'Creating…' : 'Create account and email it'}</button>
        <button type="button" className="ghost" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

export function Users({ go, query, me, toast }) {
  const [q, setQ] = useState(query.get('q') || '');
  const [filter, setFilter] = useState(query.get('filter') || '');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(q);
  useEffect(() => { const t = setTimeout(() => { setSearch(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const { data, error } = useLoad(() => adminApi(`/users?q=${encodeURIComponent(search)}&filter=${filter}&page=${page}`), [search, filter, page]);
  const [creating, setCreating] = useState(false);
  return (
    <div className="adm-page">
      {creating && <CreateUser toast={toast} onClose={() => setCreating(false)} onCreated={(u) => go(`/users/${u._id}`)} />}
      <div className="adm-toolbar">
        {me.role !== 'moderator' && <button className="adm-btn" onClick={() => setCreating((v) => !v)}>{creating ? 'Close' : '＋ Create account'}</button>}
        <input className="adm-search" placeholder="Search name, username, email or ID" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="adm-seg">{[['', 'All'], ['online', 'Online'], ['new', 'New'], ['muted', 'Muted'], ['banned', 'Banned']].map(([v, l]) => <button key={v} className={filter === v ? 'on' : ''} onClick={() => { setFilter(v); setPage(1); }}>{l}</button>)}</div>
      </div>
      {error && <Empty>{error}</Empty>}
      {data && (
        <div className="adm-card adm-table-wrap">
          <table className="adm-table">
            <thead><tr><th>User</th><th>Email</th><th>Messages</th><th>Flags / reports</th><th>Last seen</th><th>Joined</th></tr></thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u._id} onClick={() => go(`/users/${u._id}`)}>
                  <td><UserChip user={u} /></td>
                  <td>{u.email || <span className="adm-muted">—</span>} {u.emailVerified && <span title="verified">✓</span>}</td>
                  <td>{u.messages}</td>
                  <td>{u.openFlags ? <Badge tone="red">{u.openFlags} flags</Badge> : null} {u.openReports ? <Badge tone="orange">{u.openReports} reports</Badge> : null}{!u.openFlags && !u.openReports && <span className="adm-muted">—</span>}</td>
                  <td>{u.online ? <Badge tone="green">Online</Badge> : fmtAgo(u.lastSeen)}</td>
                  <td>{fmtDate(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.users.length === 0 && <Empty>No users found.</Empty>}
          <Pager page={page} total={data.total} limit={25} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

// ---------------- One user ----------------
export function UserDetail({ id, go, me, toast }) {
  const { data, error, reload } = useLoad(() => adminApi(`/users/${id}`), [id]);
  const convs = useLoad(() => adminApi(`/users/${id}/conversations`), [id]);
  const [busy, setBusy] = useState(false);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return <Empty>Loading…</Empty>;
  const u = data.user;

  const act = async (path, body, msg) => {
    setBusy(true);
    try { await adminApi(`/users/${id}/${path}`, { method: 'POST', body }); toast(msg); reload(); }
    catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };
  const ban = () => { const reason = prompt(`Ban @${u.username}? Write the reason (they will see it):`); if (reason?.trim()) act('ban', { reason }, 'User banned and logged out'); };
  const mute = () => { const m = prompt('Mute for how many minutes? (60 = 1 hour, 1440 = 1 day)', '60'); if (m && +m > 0) act('mute', { minutes: +m }, `Muted for ${m} minutes`); };
  // Set a new login password (admin/owner only; server: POST /users/:id/password)
  const setPassword = async () => {
    const pw = prompt(`New password for @${u.username}.\nLeave empty to generate a strong one.\n(8+ characters, a letter and a number)`, '');
    if (pw === null) return; // cancelled
    const reason = prompt('Why are you changing it? (saved in the audit log)');
    if (!reason?.trim()) return;
    setBusy(true);
    try {
      const r = await adminApi(`/users/${id}/password`, { method: 'POST', body: { password: pw, reason } });
      alert(`Password changed. @${u.username} was logged out everywhere.\n\nNew password: ${r.password}\n\n${r.emailed ? 'It was also emailed to them.' : "The email didn't send. Give it to them privately."}`);
      reload();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };
  const del = async () => {
    const c = prompt(`This deletes @${u.username} and ALL their messages forever. Type the username to confirm:`);
    if (!c) return;
    try { await adminApi(`/users/${id}`, { method: 'DELETE', body: { confirm: c } }); toast('Account deleted'); go('/users'); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="adm-page">
      <button className="adm-back" onClick={() => go('/users')}>‹ All users</button>
      <div className="adm-card adm-profile">
        <Avatar user={u} size={84} online={u.online} />
        <div className="adm-profile-main">
          <h2>{u.name} {u.banned && <Badge tone="red">Banned</Badge>} {u.mutedUntil && <Badge tone="orange">Muted until {fmtDate(u.mutedUntil)}</Badge>}</h2>
          <p className="adm-muted">@{u.username} · {u.email || 'no email'} {u.emailVerified ? '(verified)' : ''} {u.google ? '· Google' : ''}</p>
          <p className="adm-muted">“{u.about}”</p>
          {u.banned && <p className="adm-warn">Ban reason: {u.bannedReason}</p>}
          <div className="adm-kv">
            <span>Joined <b>{fmtDate(u.createdAt)}</b></span>
            <span>Last seen <b>{u.online ? 'online now' : fmtDate(u.lastSeen)}</b></span>
            <span>Last login <b>{fmtDate(u.lastLoginAt)}</b></span>
            <span>Last IP <b>{u.lastIp || '—'}</b></span>
            <span>User ID <b>{u._id}</b></span>
          </div>
        </div>
        <div className="adm-actions">
          {u.banned ? <button disabled={busy} onClick={() => act('unban', {}, 'User unbanned')}>Unban</button> : <button className="danger" disabled={busy} onClick={ban}>Ban</button>}
          {u.mutedUntil ? <button disabled={busy} onClick={() => act('unmute', {}, 'Unmuted')}>Unmute</button> : <button disabled={busy} onClick={mute}>Mute</button>}
          <button disabled={busy} onClick={() => act('logout', {}, 'Logged out of all devices')}>Force log out</button>
          {me.role !== 'moderator' && <button disabled={busy} onClick={setPassword}>Change password</button>}
          {me.role !== 'moderator' && <button className="danger ghost" disabled={busy} onClick={del}>Delete account</button>}
        </div>
      </div>

      <div className="adm-stats">
        <Stat label="Messages sent" value={data.stats.sent} />
        <Stat label="Messages received" value={data.stats.received} />
        <Stat label="Contacts" value={data.stats.contacts} />
        <Stat label="Online · 7 days" value={`${data.stats.hours7}h`} />
        <Stat label="Online · 30 days" value={`${data.stats.hours30}h`} />
        <Stat label="Reports made" value={data.stats.reportsBy} />
      </div>

      <Bars data={data.activity} field="hours" label="Hours online per day · last 30 days" color="#f1aa9b" format={(v) => `${(+v).toFixed(1)}h`} />

      <div className="adm-grid2">
        <div className="adm-card">
          <h3>Conversations</h3>
          {!convs.data ? <Empty>Loading…</Empty> : convs.data.conversations.length === 0 ? <Empty>No chats yet.</Empty> : (
            <div className="adm-list">
              {convs.data.conversations.map((c) => (
                <div key={c.user._id} className="adm-row clickable" onClick={() => go(`/chat/${id}/${c.user._id}`)}>
                  <UserChip user={c.user} sub={`${c.count} messages`} />
                  <span className="adm-muted adm-ellipsis">{c.last.type === 'text' ? c.last.text : `[${c.last.type}]`}</span>
                  <span className="adm-muted">{fmtAgo(c.last.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
          {convs.data?.groups?.length > 0 && (
            <>
              <h3 style={{ marginTop: 18 }}>Groups</h3>
              <div className="adm-list">
                {convs.data.groups.map((g) => (
                  <div key={g._id} className="adm-row clickable" onClick={() => go(`/group/${g._id}`)}>
                    <UserChip user={{ _id: g._id, name: g.name, username: `${g.members} members`, avatarUrl: g.avatarUrl }} />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="adm-card">
          <h3>Safety flags</h3>
          {data.flags.length === 0 ? <Empty>No flags.</Empty> : data.flags.map((f) => (
            <div key={f._id} className="adm-flagline" onClick={() => go(f.group ? `/group/${f.group}?focus=${f.message}` : `/chat/${id}/${f.to}?focus=${f.message}`)}>
              <Badge tone={KIND_TONE[f.kind]}>{f.kind}</Badge> <Badge tone={SEV_TONE[f.severity]}>{f.severity}</Badge> <span>“{f.snippet}”</span> <small className="adm-muted">{fmtAgo(f.createdAt)} · {f.status}</small>
            </div>
          ))}
          <h3 style={{ marginTop: 18 }}>Reports against this user</h3>
          {data.reportsAgainst.length === 0 ? <Empty>No reports.</Empty> : data.reportsAgainst.map((r) => (
            <div key={r._id} className="adm-flagline"><Badge tone="orange">{r.reason}</Badge> by @{r.reporter?.username} <small className="adm-muted">{fmtAgo(r.createdAt)} · {r.status}</small>{r.details && <div className="adm-muted">“{r.details}”</div>}</div>
          ))}
          <h3 style={{ marginTop: 18 }}>Support tickets</h3>
          {data.tickets.length === 0 ? <Empty>None.</Empty> : data.tickets.map((t) => (
            <div key={t._id} className="adm-flagline clickable" onClick={() => go(`/tickets/${t._id}`)}>{t.subject} <small className="adm-muted">· {t.status} · {fmtAgo(t.lastActivity)}</small></div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- Chat viewer ----------------
function MsgBody({ m }) {
  if (m.removedByAdmin) return <em className="adm-muted">🚫 Removed by an admin</em>;
  if (m.viewOnce) return <span>🕶️ View-once photo <em className="adm-muted">(private: admins can’t see it)</em></span>;
  if (m.type === 'image') return <a href={fileUrl(m.imageUrl)} target="_blank" rel="noreferrer"><img className="adm-msg-img" src={fileUrl(m.imageUrl)} alt="" /></a>;
  if (m.type === 'gif') return <img className="adm-msg-img" src={m.imageUrl} alt="GIF" />;
  if (m.type === 'sticker') return <span>✨ Sticker: {m.sticker}</span>;
  if (m.type === 'audio') return <audio controls preload="none" src={fileUrl(m.audioUrl)} />;
  if (m.type === 'call') return <span>📞 {m.call?.kind} call · {m.call?.status}{m.call?.duration ? ` · ${m.call.duration}s` : ''}</span>;
  return <span className="adm-msg-text">{m.text}</span>;
}

export function ChatViewer({ a, b, go, query, toast }) {
  const focus = query.get('focus');
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const box = useRef(null);
  const load = useCallback(async (before) => {
    try {
      const d = await adminApi(`/chats/${a}/${b}${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      setState((s) => (before && s ? { ...d, messages: [...d.messages, ...s.messages] } : d));
    } catch (e) { setError(e.message); }
  }, [a, b]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!state) return;
    const el = focus && document.getElementById(`m-${focus}`);
    if (el) el.scrollIntoView({ block: 'center' });
    else if (box.current && !state.prepended) box.current.scrollTop = box.current.scrollHeight;
  }, [state, focus]);
  if (error) return <Empty>{error}</Empty>;
  if (!state) return <Empty>Loading…</Empty>;
  const [ua, ub] = [state.users.find((u) => u._id === a), state.users.find((u) => u._id === b)];
  const remove = async (m) => {
    if (!confirm('Remove this message for both people?')) return;
    try { await adminApi(`/messages/${m._id}`, { method: 'DELETE' }); toast('Message removed'); setState((s) => ({ ...s, messages: s.messages.map((x) => (x._id === m._id ? { ...x, removedByAdmin: true } : x)) })); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="adm-page adm-chatpage">
      <button className="adm-back" onClick={() => go(`/users/${a}`)}>‹ Back to user</button>
      <div className="adm-card adm-chathead">
        <UserChip user={ua} onOpen={(id) => go(`/users/${id}`)} /> <span className="adm-muted">⇄</span> <UserChip user={ub} onOpen={(id) => go(`/users/${id}`)} />
        <span className="adm-muted adm-right">Viewing is recorded in the activity log</span>
      </div>
      <div className="adm-card"><AiScanCard body={{ a, b }} toast={toast} onOpenMessage={(id) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: 'center' })} /></div>
      <div className="adm-card adm-chatbox" ref={box}>
        {state.more && <button className="adm-more" onClick={() => load(state.messages[0]?.createdAt)}>Load older messages</button>}
        {state.messages.length === 0 && <Empty>No messages.</Empty>}
        {state.messages.map((m) => (
          <div key={m._id} id={`m-${m._id}`} className={`adm-msg ${m.from === a ? 'left' : 'right'} ${focus === m._id ? 'focus' : ''}`}>
            <div className="adm-msg-bubble">
              <MsgBody m={m} />
              <div className="adm-msg-meta">{fmtDate(m.createdAt)} · {m.status}{!m.removedByAdmin && <button title="Remove message" onClick={() => remove(m)}>🗑</button>}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- Message search ----------------
export function SearchMessages({ go }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const run = async (e) => {
    e?.preventDefault();
    setError('');
    try { setRes(await adminApi(`/messages/search?q=${encodeURIComponent(q)}`)); } catch (er) { setError(er.message); }
  };
  return (
    <div className="adm-page">
      <form className="adm-toolbar" onSubmit={run}>
        <input className="adm-search" placeholder="Search words in all messages (e.g. a phone number, a link, a name)" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="adm-btn">Search</button>
      </form>
      <p className="adm-muted">Searches are recorded in the activity log.</p>
      {error && <Empty>{error}</Empty>}
      {res && (
        <div className="adm-card">
          <h3>{res.total} result{res.total === 1 ? '' : 's'}</h3>
          {res.messages.map((m) => (
            <div key={m._id} className="adm-row clickable" onClick={() => (m.group ? go(`/group/${m.group}?focus=${m._id}`) : m.from && m.to && go(`/chat/${m.from._id}/${m.to._id}?focus=${m._id}`))}>
              <UserChip user={m.from} /> <span className="adm-muted">→</span> {m.group ? <Badge tone="blue">group</Badge> : <UserChip user={m.to} />}
              <span className="adm-ellipsis">“{m.text}”</span><span className="adm-muted">{fmtAgo(m.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Groups ----------------
export function Groups({ go }) {
  const [q, setQ] = useState('');
  const [pg, setPg] = useState(1);
  const { data, error } = useLoad(() => adminApi(`/groups?q=${encodeURIComponent(q)}&page=${pg}`), [q, pg]);
  return (
    <div className="adm-page">
      <div className="adm-toolbar"><input className="adm-search" placeholder="Search group name" value={q} onChange={(e) => { setQ(e.target.value); setPg(1); }} /></div>
      {error && <Empty>{error}</Empty>}
      <div className="adm-card">
        {!data ? <Empty>Loading…</Empty> : data.groups.length === 0 ? <Empty>No groups yet.</Empty> : (
          <table className="adm-table">
            <thead><tr><th>Group</th><th>Members</th><th>Messages</th><th>Last activity</th><th>Created</th></tr></thead>
            <tbody>
              {data.groups.map((g) => (
                <tr key={g._id} className="clickable" onClick={() => go(`/group/${g._id}`)}>
                  <td><UserChip user={{ _id: g._id, name: g.name, username: 'group', avatarUrl: g.avatarUrl }} /></td>
                  <td>{g.members}</td><td>{g.messages}</td><td>{fmtAgo(g.lastAt)}</td><td>{fmtDate(g.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pager page={pg} total={data.total} limit={50} onPage={setPg} />}
      </div>
    </div>
  );
}

export function GroupViewer({ id, go, query, toast }) {
  const focus = query.get('focus');
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const box = useRef(null);
  const load = useCallback(async (before) => {
    try {
      const d = await adminApi(`/groups/${id}${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      setState((s) => (before && s ? { ...d, messages: [...d.messages, ...s.messages], prepended: true } : d));
    } catch (e) { setError(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!state) return;
    const el = focus && document.getElementById(`m-${focus}`);
    if (el) el.scrollIntoView({ block: 'center' });
    else if (box.current && !state.prepended) box.current.scrollTop = box.current.scrollHeight;
  }, [state, focus]);
  if (error) return <Empty>{error}</Empty>;
  if (!state) return <Empty>Loading…</Empty>;
  const people = new Map([...state.members, ...state.others].map((u) => [u._id, u]));
  const remove = async (m) => {
    if (!confirm('Remove this message for everyone in the group?')) return;
    try { await adminApi(`/messages/${m._id}`, { method: 'DELETE' }); toast('Message removed'); setState((s) => ({ ...s, messages: s.messages.map((x) => (x._id === m._id ? { ...x, removedByAdmin: true } : x)) })); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="adm-page adm-chatpage">
      <button className="adm-back" onClick={() => go('/groups')}>‹ All groups</button>
      <div className="adm-card adm-chathead adm-grouphead">
        <UserChip user={{ _id: state.group._id, name: state.group.name, username: `${state.members.length} members`, avatarUrl: state.group.avatarUrl }} />
        <div className="adm-groupmembers">
          {state.members.map((u) => (
            <span key={u._id} className="adm-gm" onClick={() => go(`/users/${u._id}`)} title={`@${u.username}`}>{u.name}{state.group.admins.includes(u._id) && <Badge tone="green">admin</Badge>}</span>
          ))}
        </div>
        <span className="adm-muted adm-right">Viewing is recorded in the activity log</span>
      </div>
      <div className="adm-card"><AiScanCard body={{ group: id }} toast={toast} onOpenMessage={(mid) => document.getElementById(`m-${mid}`)?.scrollIntoView({ block: 'center' })} /></div>
      <div className="adm-card adm-chatbox" ref={box}>
        {state.more && <button className="adm-more" onClick={() => load(state.messages[0]?.createdAt)}>Load older messages</button>}
        {state.messages.length === 0 && <Empty>No messages.</Empty>}
        {state.messages.map((m) => m.type === 'system' ? (
          <div key={m._id} className="adm-sys">{m.text} · {fmtDate(m.createdAt)}</div>
        ) : (
          <div key={m._id} id={`m-${m._id}`} className={`adm-msg left ${focus === m._id ? 'focus' : ''}`}>
            <div className="adm-msg-bubble">
              <div className="adm-msg-from" onClick={() => go(`/users/${m.from}`)}>{people.get(String(m.from))?.name || 'Deleted user'} <small className="adm-muted">@{people.get(String(m.from))?.username}</small></div>
              {m.deleted ? <em className="adm-muted">Deleted by sender</em> : <MsgBody m={m} />}
              <div className="adm-msg-meta">{fmtDate(m.createdAt)}{m.editedAt ? ' · edited' : ''}{!m.removedByAdmin && !m.deleted && <button title="Remove message" onClick={() => remove(m)}>🗑</button>}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
