import { useState } from 'react';
import { startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { adminApi, fmtAgo, fmtDate } from './adminApi';
import { useLoad } from './pagesMain';
import { AiScanCard, Badge, Empty, KIND_TONE, Pager, SEV_TONE, STATUS_TONE, UserChip } from './ui';

const GuestChip = ({ guest }) => (
  <span className="adm-userchip"><span className="adm-guest-av">👤</span><span><strong>{guest?.name || 'Guest'}</strong><small>{guest?.email} · not logged in</small></span><Badge tone="blue">Guest</Badge></span>
);

const Seg = ({ value, onChange, options }) => (
  <div className="adm-seg">{options.map(([v, l]) => <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
);

// ---------------- Flags ----------------
export function Flags({ go, toast, live }) {
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad(() => adminApi(`/flags?status=${status}&page=${page}`), [status, page, live?.flags]);
  const set = async (f, s) => {
    const note = s === 'reviewed' ? prompt('Note (optional): what did you do?') ?? '' : '';
    try { await adminApi(`/flags/${f._id}`, { method: 'PATCH', body: { status: s, note } }); toast(s === 'dismissed' ? 'Dismissed' : 'Marked as reviewed'); reload(); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="adm-page">
      <div className="adm-toolbar"><Seg value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[['open', 'Open'], ['reviewed', 'Reviewed'], ['dismissed', 'Dismissed'], ['all', 'All']]} /></div>
      <p className="adm-muted">Automatic warnings for possible terrorism, violence, scams, abuse, adult content and spam. They can be wrong — always read the chat before acting.</p>
      {error && <Empty>{error}</Empty>}
      {data && (data.flags.length === 0 ? <Empty>No flags here. 🎉</Empty> : (
        <div className="adm-cards">
          {data.flags.map((f) => (
            <div key={f._id} className={`adm-card adm-flag sev-${f.severity}`}>
              <div className="adm-flag-top"><Badge tone={KIND_TONE[f.kind]}>{f.kind}</Badge><Badge tone={SEV_TONE[f.severity]}>{f.severity} risk</Badge><Badge tone={STATUS_TONE[f.status]}>{f.status}</Badge><span className="adm-muted adm-right">{fmtDate(f.createdAt)}</span></div>
              <p className="adm-flag-reason">{f.reason}</p>
              {f.snippet && <blockquote>“{f.snippet}”</blockquote>}
              <div className="adm-row"><UserChip user={f.user} onOpen={(id) => go(`/users/${id}`)} /> {f.to && <><span className="adm-muted">to</span><UserChip user={f.to} onOpen={(id) => go(`/users/${id}`)} /></>}</div>
              {f.note && <p className="adm-muted">Note: {f.note}</p>}
              <AiScanCard body={{ flagId: f._id }} initial={f.aiScan} toast={toast} onOpenMessage={(id) => go(f.group ? `/group/${f.group}?focus=${id}` : `/chat/${f.user._id}/${f.to._id}?focus=${id}`)} />
              <div className="adm-actions row">
                {f.group ? <button onClick={() => go(`/group/${f.group}?focus=${f.message}`)}>Open group chat</button> : f.user && f.to && <button onClick={() => go(`/chat/${f.user._id}/${f.to._id}?focus=${f.message}`)}>Open chat</button>}
                {f.user && <button onClick={() => go(`/users/${f.user._id}`)}>User actions</button>}
                {f.status === 'open' && <><button onClick={() => set(f, 'reviewed')}>Reviewed</button><button className="ghost" onClick={() => set(f, 'dismissed')}>Dismiss</button></>}
              </div>
            </div>
          ))}
          <Pager page={page} total={data.total} limit={30} onPage={setPage} />
        </div>
      ))}
    </div>
  );
}

// ---------------- Reports ----------------
const REASON_LABEL = { spam: 'Spam', harassment: 'Harassment', threats: 'Threats', terrorism: 'Terrorism', scam: 'Scam / fraud', nudity: 'Nudity', fake: 'Fake account', other: 'Other' };
export function Reports({ go, toast, live }) {
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad(() => adminApi(`/reports?status=${status}&page=${page}`), [status, page, live?.reports]);
  const set = async (r, s) => {
    const resolution = s === 'resolved' || s === 'dismissed' ? prompt('What was decided? (saved with the report)') ?? '' : '';
    try { await adminApi(`/reports/${r._id}`, { method: 'PATCH', body: { status: s, resolution } }); toast('Report updated'); reload(); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="adm-page">
      <div className="adm-toolbar"><Seg value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[['open', 'Open'], ['reviewing', 'Reviewing'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed'], ['all', 'All']]} /></div>
      {error && <Empty>{error}</Empty>}
      {data && (data.reports.length === 0 ? <Empty>No reports here.</Empty> : (
        <div className="adm-cards">
          {data.reports.map((r) => (
            <div key={r._id} className="adm-card adm-flag">
              <div className="adm-flag-top"><Badge tone={['terrorism', 'threats'].includes(r.reason) ? 'red' : 'orange'}>{REASON_LABEL[r.reason]}</Badge><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge><span className="adm-muted adm-right">{fmtDate(r.createdAt)}</span></div>
              <div className="adm-row"><span className="adm-muted">Reported:</span><UserChip user={r.reported} onOpen={(id) => go(`/users/${id}`)} /><span className="adm-muted">by</span><UserChip user={r.reporter} onOpen={(id) => go(`/users/${id}`)} /></div>
              {r.details && <blockquote>“{r.details}”</blockquote>}
              {r.message && <p className="adm-muted">Reported message: “{r.message.text || `[${r.message.type}]`}”</p>}
              {r.reported && r.reporter && <AiScanCard body={{ reportId: r._id }} initial={r.aiScan} toast={toast} onOpenMessage={(id) => go(`/chat/${r.reported._id}/${r.reporter._id}?focus=${id}`)} />}
              {r.resolution && <p className="adm-muted">Decision: {r.resolution} {r.handledBy ? `— ${r.handledBy.name}` : ''}</p>}
              <div className="adm-actions row">
                {r.reported && r.reporter && <button onClick={() => go(`/chat/${r.reported._id}/${r.reporter._id}${r.message ? `?focus=${r.message._id}` : ''}`)}>Open chat</button>}
                {r.reported && <button onClick={() => go(`/users/${r.reported._id}`)}>User actions</button>}
                {r.status === 'open' && <button onClick={() => set(r, 'reviewing')}>Start review</button>}
                {r.status !== 'resolved' && <button onClick={() => set(r, 'resolved')}>Resolve</button>}
                {r.status !== 'dismissed' && <button className="ghost" onClick={() => set(r, 'dismissed')}>Dismiss</button>}
              </div>
            </div>
          ))}
          <Pager page={page} total={data.total} limit={30} onPage={setPage} />
        </div>
      ))}
    </div>
  );
}

// ---------------- Premium ----------------
const PLAN_LABEL = { monthly: 'Monthly · ₹9', yearly: 'Yearly · ₹99', gift: 'Gift' };
export function PremiumAdmin({ go, toast, live }) {
  const [status, setStatus] = useState('pending');
  const [tab, setTab] = useState('requests');
  const { data, error, reload } = useLoad(() => adminApi(`/premium?status=${status}`), [status, live?.premium]);
  const [gift, setGift] = useState({ q: '', users: [], user: null, days: 30 });
  const grant = async (body, msg) => { try { await adminApi('/premium/grant', { method: 'POST', body }); toast(msg); reload(); } catch (e) { toast(e.message, 'error'); } };
  const approve = (r) => { const reply = prompt(`Approve ${PLAN_LABEL[r.plan]} for @${r.user?.username}?${r.reference ? `\nPayment reference: ${r.reference}` : ''}\n\nOptional message to the student:`, 'Welcome to Premium! ✨'); if (reply !== null) grant({ userId: r.user._id, plan: r.plan, requestId: r._id, reply }, 'Premium activated'); };
  const reject = async (r) => { const reply = prompt(`Reject @${r.user?.username}'s request? Reason (the student sees it):`); if (reply === null) return; try { await adminApi(`/premium/requests/${r._id}`, { method: 'PATCH', body: { status: 'rejected', reply } }); toast('Request rejected'); reload(); } catch (e) { toast(e.message, 'error'); } };
  const revoke = async (u) => { const reason = prompt(`Remove Premium from @${u.username}? Reason (saved in the activity log):`); if (reason === null) return; try { await adminApi('/premium/revoke', { method: 'POST', body: { userId: u._id, reason } }); toast('Premium removed'); reload(); } catch (e) { toast(e.message, 'error'); } };
  const search = async (q) => { setGift((g) => ({ ...g, q, user: null })); if (q.trim().length < 2) return setGift((g) => ({ ...g, users: [] })); try { const d = await adminApi(`/users?q=${encodeURIComponent(q)}&limit=6`); setGift((g) => ({ ...g, users: d.users })); } catch { /* ignore */ } };
  return (
    <div className="adm-page">
      <div className="adm-stats">
        <div className="adm-card adm-stat"><small>Premium users</small><b>{data?.active ?? '…'}</b></div>
        <div className="adm-card adm-stat"><small>Waiting requests</small><b>{data?.pending ?? '…'}</b></div>
        <div className="adm-card adm-stat"><small>Plans</small><b className="adm-plans">₹9 / month · ₹99 / year</b></div>
      </div>
      <p className="adm-muted">Online payments aren’t connected yet. Students send a request (optionally with a UPI / payment reference); check the payment, then approve. Every decision is saved in the activity log.</p>
      <div className="adm-toolbar">
        <Seg value={tab} onChange={setTab} options={[['requests', 'Requests'], ['members', 'Premium users'], ['gift', 'Gift Premium']]} />
        {tab === 'requests' && <Seg value={status} onChange={setStatus} options={[['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled'], ['all', 'All']]} />}
      </div>
      {error && <Empty>{error}</Empty>}
      {data && tab === 'requests' && (data.requests.length === 0 ? <Empty>No requests here.</Empty> : (
        <div className="adm-cards">
          {data.requests.map((r) => (
            <div key={r._id} className="adm-card adm-flag">
              <div className="adm-flag-top"><Badge tone={r.plan === 'yearly' ? 'green' : 'blue'}>{PLAN_LABEL[r.plan]}</Badge><Badge tone={STATUS_TONE[r.status === 'approved' ? 'resolved' : r.status === 'pending' ? 'open' : 'dismissed']}>{r.status}</Badge><span className="adm-muted adm-right">{fmtDate(r.createdAt)}</span></div>
              <div className="adm-row"><UserChip user={r.user} onOpen={(id) => go(`/users/${id}`)} />{r.user?.premium && <Badge tone="green">Premium until {fmtDate(r.user.premium.until)}</Badge>}</div>
              {r.reference && <p>Payment reference: <strong>{r.reference}</strong></p>}
              {r.note && <blockquote>“{r.note}”</blockquote>}
              {r.decidedBy && <p className="adm-muted">{r.status} by {r.decidedBy} · {fmtAgo(r.decidedAt)}{r.reply ? ` · “${r.reply}”` : ''}</p>}
              {r.status === 'pending' && r.user && <div className="adm-actions row"><button onClick={() => approve(r)}>Approve</button><button className="ghost" onClick={() => reject(r)}>Reject</button></div>}
            </div>
          ))}
        </div>
      ))}
      {data && tab === 'members' && (data.members.length === 0 ? <Empty>No Premium users yet.</Empty> : (
        <div className="adm-card adm-table-wrap">
          <table className="adm-table">
            <thead><tr><th>User</th><th>Plan</th><th>Since</th><th>Ends</th><th>Given by</th><th /></tr></thead>
            <tbody>
              {data.members.map((u) => (
                <tr key={u._id}>
                  <td><UserChip user={u} onOpen={(id) => go(`/users/${id}`)} /></td>
                  <td>{PLAN_LABEL[u.premium.plan] || u.premium.plan}</td>
                  <td>{fmtDate(u.premium.since)}</td>
                  <td>{fmtDate(u.premium.until)}</td>
                  <td className="adm-muted">{u.premium.by}</td>
                  <td><div className="adm-actions row"><button onClick={() => grant({ userId: u._id, plan: 'monthly' }, '+30 days added')}>+30 days</button><button className="ghost" onClick={() => revoke(u)}>Remove</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {tab === 'gift' && (
        <div className="adm-card adm-gift">
          <h3>🎁 Gift Premium</h3>
          <input value={gift.q} onChange={(e) => search(e.target.value)} placeholder="Search name, username or email" />
          {!gift.user && gift.users.map((u) => <button key={u._id} className="adm-pick" onClick={() => setGift((g) => ({ ...g, user: u, users: [] }))}><UserChip user={u} /></button>)}
          {gift.user && (
            <>
              <div className="adm-row"><UserChip user={gift.user} /><button className="ghost" onClick={() => setGift((g) => ({ ...g, user: null }))}>Change</button></div>
              <label>Days <select value={gift.days} onChange={(e) => setGift((g) => ({ ...g, days: Number(e.target.value) }))}>{[7, 30, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
              <div className="adm-actions row"><button onClick={() => grant({ userId: gift.user._id, days: gift.days }, `Gifted ${gift.days} days of Premium`)}>Gift Premium</button></div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- Support tickets ----------------
export function Tickets({ go, live }) {
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const { data, error } = useLoad(() => adminApi(`/tickets?status=${status}&page=${page}`), [status, page, live?.tickets]);
  return (
    <div className="adm-page">
      <div className="adm-toolbar"><Seg value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[['open', 'Needs reply'], ['pending', 'Waiting for user'], ['closed', 'Closed'], ['all', 'All']]} /></div>
      {error && <Empty>{error}</Empty>}
      {data && (
        <div className="adm-card adm-table-wrap">
          <table className="adm-table">
            <thead><tr><th>Subject</th><th>User</th><th>Category</th><th>Priority</th><th>Status</th><th>Last activity</th></tr></thead>
            <tbody>{data.tickets.map((t) => (
              <tr key={t._id} onClick={() => go(`/tickets/${t._id}`)}>
                <td><strong>{t.subject}</strong> <small className="adm-muted">({t.count})</small> {t.lastFrom === 'user' && t.status !== 'closed' && <Badge tone="orange">new reply</Badge>}</td>
                <td>{t.user ? <UserChip user={t.user} /> : <GuestChip guest={t.guest} />}</td><td>{t.category}</td>
                <td><Badge tone={{ urgent: 'red', high: 'orange', normal: 'grey', low: 'grey' }[t.priority]}>{t.priority}</Badge></td>
                <td><Badge tone={STATUS_TONE[t.status]}>{t.status}</Badge></td><td>{fmtAgo(t.lastActivity)}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.tickets.length === 0 && <Empty>No tickets here.</Empty>}
          <Pager page={page} total={data.total} limit={30} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

export function TicketView({ id, go, toast }) {
  const { data, error, reload } = useLoad(() => adminApi(`/tickets/${id}`), [id]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return <Empty>Loading…</Empty>;
  const t = data.ticket;
  const reply = async (status) => {
    setBusy(true);
    try {
      const r = await adminApi(`/tickets/${id}/reply`, { method: 'POST', body: { text, status } });
      setText('');
      toast(r.guest ? (r.emailed ? `Reply emailed to ${t.guest?.email}` : 'Saved, but the email could not be sent (email not set up).') : 'Reply sent', r.guest && !r.emailed ? 'error' : 'ok');
      reload();
    }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const patch = async (body) => { try { await adminApi(`/tickets/${id}`, { method: 'PATCH', body }); reload(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="adm-page">
      <button className="adm-back" onClick={() => go('/tickets')}>‹ All tickets</button>
      <div className="adm-card">
        <div className="adm-flag-top"><h2 style={{ margin: 0 }}>{t.subject}</h2><Badge tone={STATUS_TONE[t.status]}>{t.status}</Badge><span className="adm-muted adm-right">Opened {fmtDate(t.createdAt)}</span></div>
        <div className="adm-row">{t.user ? <UserChip user={t.user} onOpen={(uid) => go(`/users/${uid}`)} /> : <GuestChip guest={t.guest} />}<span className="adm-muted">Category: {t.category}</span>
          <select value={t.priority} onChange={(e) => patch({ priority: e.target.value })}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}</select>
          {t.status !== 'closed' ? <button className="adm-btn ghost" onClick={() => patch({ status: 'closed' })}>Close ticket</button> : <button className="adm-btn ghost" onClick={() => patch({ status: 'open' })}>Reopen</button>}
        </div>
      </div>
      <div className="adm-card adm-thread">
        {t.messages.map((m, i) => (
          <div key={i} className={`adm-msg ${m.from === 'user' ? 'left' : 'right'}`}><div className="adm-msg-bubble"><span className="adm-msg-text">{m.text}</span><div className="adm-msg-meta">{m.from === 'user' ? (t.user ? `@${t.user.username}` : `${t.guest?.name} (guest)`) : m.adminName || 'Admin'} · {fmtDate(m.at)}</div></div></div>
        ))}
      </div>
      <div className="adm-card adm-reply">
        {!t.user && <p className="adm-muted" style={{ marginTop: 0 }}>This person isn't logged in — your reply will be emailed to <b>{t.guest?.email}</b>.</p>}
        <textarea rows={4} placeholder={t.user ? 'Write a reply to the user…' : 'Write a reply (sent by email)…'} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
        <div className="adm-actions row"><button disabled={busy || !text.trim()} onClick={() => reply('pending')}>Send reply</button><button className="ghost" disabled={busy || !text.trim()} onClick={() => reply('closed')}>Send & close</button></div>
      </div>
    </div>
  );
}

// ---------------- Activity log ----------------
const ACTION_LABEL = {
  login: 'Logged in', logout: 'Logged out', login_failed: 'Failed login', logout_all_devices: 'Logged out all devices', password_changed: 'Changed password',
  view_user: 'Viewed user', view_chat: 'Read a chat', search_messages: 'Searched messages', remove_message: 'Removed a message',
  ban_user: 'Banned user', unban_user: 'Unbanned user', mute_user: 'Muted user', unmute_user: 'Unmuted user', force_logout_user: 'Logged a user out', set_user_password: 'Set user password', delete_user: 'Deleted account',
  flag_reviewed: 'Reviewed flag', flag_dismissed: 'Dismissed flag', flag_open: 'Reopened flag', ticket_reply: 'Replied to ticket', ticket_update: 'Updated ticket',
  report_reviewing: 'Reviewing report', report_resolved: 'Resolved report', report_dismissed: 'Dismissed report', report_open: 'Reopened report',
  admin_created: 'Added admin', admin_updated: 'Changed admin', admin_force_logout: 'Logged an admin out', admin_removed: 'Removed admin', screen_view_requested: 'Asked to view screen', screen_view_started: 'Screen view started', screen_view_declined: 'Declined screen view', screen_view_no_answer: 'Screen view not answered', screen_view_ended: 'Screen view ended',
  meeting_created: 'Scheduled meeting', meeting_updated: 'Changed meeting', meeting_cancelled: 'Cancelled meeting', meeting_ended: 'Ended meeting',
  meeting_joined: 'Joined meeting room', meeting_left: 'Left meeting room', meeting_notes: 'Edited meeting notes',
  meeting_action_added: 'Added action item', meeting_action_updated: 'Updated action item', meeting_action_deleted: 'Deleted action item',
};
export function Audit({ go }) {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const { data, error } = useLoad(() => adminApi(`/audit?page=${page}${action ? `&action=${action}` : ''}`), [page, action]);
  return (
    <div className="adm-page">
      <div className="adm-toolbar">
        <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}><option value="">All actions</option>{Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="adm-muted">Every admin action is recorded here and can't be edited or deleted from this site.</span>
      </div>
      {error && <Empty>{error}</Empty>}
      {data && (
        <div className="adm-card adm-table-wrap">
          <table className="adm-table">
            <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Details</th><th>IP</th></tr></thead>
            <tbody>{data.logs.map((l) => (
              <tr key={l._id} onClick={() => l.targetType === 'user' && l.targetId && go(`/users/${l.targetId}`)}>
                <td>{fmtDate(l.createdAt)}</td><td>{l.adminEmail || '—'}</td>
                <td><Badge tone={l.action === 'login_failed' ? 'red' : /ban|delete|remove/.test(l.action) ? 'orange' : l.action === 'view_chat' || l.action === 'search_messages' ? 'blue' : 'grey'}>{ACTION_LABEL[l.action] || l.action}</Badge></td>
                <td className="adm-ellipsis">{l.details ? Object.entries(l.details).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' ⇄ ') : v}`).join(' · ') : ''}</td>
                <td className="adm-muted">{l.ip}</td>
              </tr>
            ))}</tbody>
          </table>
          <Pager page={page} total={data.total} limit={50} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

// ---------------- Admin team ----------------
export function Admins({ me, toast, onViewScreen }) {
  const { data, error, reload } = useLoad(() => adminApi('/admins'), []);
  const [form, setForm] = useState({ title: '', name: '', email: '', role: 'moderator', password: '' });
  const add = async (e) => {
    e.preventDefault();
    try {
      const r = await adminApi('/admins', { method: 'POST', body: form });
      // The server emails the username + temporary password when email works
      toast(r.emailed ? `Added ${form.email}. Login details were emailed to them.` : `Added ${form.email}, but the email didn't send. Give them the temporary password privately.`, r.emailed ? undefined : 'error');
      setForm({ title: '', name: '', email: '', role: 'moderator', password: '' }); reload(); }
    catch (er) { toast(er.message, 'error'); }
  };
  const patch = async (a, body) => { try { await adminApi(`/admins/${a._id}`, { method: 'PATCH', body }); toast('Updated'); reload(); } catch (e) { toast(e.message, 'error'); } };
  const resetFaceId = async (a) => {
    if (!confirm(`Remove all Face ID devices of ${a.name}? (e.g. a lost phone) They can add them again after logging in with password + email code.`)) return;
    try { await adminApi(`/admins/${a._id}/passkeys`, { method: 'DELETE' }); toast('Face ID reset'); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  // Remove an admin from the team permanently (owner only; server: DELETE /admins/:id)
  const remove = async (a) => {
    if (!confirm(`Remove ${a.name} (${a.email}) from the admin team? They are logged out now and can't log in again. This can't be undone; add them again if needed.`)) return;
    try { await adminApi(`/admins/${a._id}`, { method: 'DELETE' }); toast(`${a.name} removed from the admin team`); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const kick = async (a) => { try { await adminApi(`/admins/${a._id}/logout`, { method: 'POST' }); toast('Logged out everywhere'); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="adm-page">
      {error && <Empty>{error}</Empty>}
      <div className="adm-card adm-table-wrap">
        <h3>Admin team</h3>
        <table className="adm-table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Face ID</th><th>Last login</th><th /></tr></thead>
          <tbody>{data?.admins.map((a) => (
            <tr key={a._id}>
              <td>{a.name} {a._id === me._id && <Badge tone="blue">you</Badge>}</td><td>{a.email}</td>
              <td>{me.role === 'owner' && a._id !== me._id ? <select value={a.role} onChange={(e) => patch(a, { role: e.target.value })}><option>owner</option><option>admin</option><option>moderator</option></select> : a.role}</td>
              <td>{a.active ? <Badge tone="green">active</Badge> : <Badge tone="red">disabled</Badge>} {a.mustChangePassword && <Badge tone="orange">temp password</Badge>}</td>
              <td>{a.faceIdDevices ? <Badge tone="green">{a.faceIdDevices} device{a.faceIdDevices > 1 ? 's' : ''}</Badge> : <span className="adm-muted">—</span>}</td>
              <td>{fmtDate(a.lastLoginAt)}<br /><small className="adm-muted">{a.lastLoginIp}</small></td>
              <td>{me.role === 'owner' && a._id !== me._id && <div className="adm-actions row"><button onClick={() => patch(a, { active: !a.active })}>{a.active ? 'Disable' : 'Enable'}</button><button className="ghost" onClick={() => kick(a)}>Log out</button>{a.active && <button className="ghost" onClick={() => onViewScreen(a)}>View screen</button>}{a.faceIdDevices > 0 && <button className="ghost" onClick={() => resetFaceId(a)}>Reset Face ID</button>}<button className="danger ghost" onClick={() => remove(a)}>Remove admin</button></div>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {me.role === 'owner' && (
        <form className="adm-card adm-form" onSubmit={add}>
          <h3>Add an admin</h3>
          <p className="adm-muted"><b>Moderators</b> can review users, chats, flags, reports and tickets. <b>Admins</b> can also delete accounts and see the team. Only <b>owners</b> add or remove admins. The new admin gets an email with their username and temporary password, and must set their own password at first login.</p>
          <div className="adm-form-grid">
            {/* Title is only used in the welcome email: "Welcome to the admin community, Mr. Arjun!" */}
            <label>Title<select value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}><option value="">None</option><option>Mr.</option><option>Mrs.</option><option>Ms.</option><option>Dr.</option></select></label>
            <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
            <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <label>Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="moderator">Moderator</option><option value="admin">Admin</option></select></label>
            <label>Temporary password<input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="10+ chars, letter, number, symbol" required /></label>
          </div>
          <button className="adm-btn">Add admin</button>
        </form>
      )}
    </div>
  );
}

// ---------------- My account ----------------
// Face ID / fingerprint for admin login
function FaceIdCard({ toast }) {
  const { data, reload } = useLoad(() => adminApi('/auth/passkeys'), []);
  const [busy, setBusy] = useState(false);
  const supported = browserSupportsWebAuthn();
  const add = async () => {
    setBusy(true);
    try {
      const { options, challengeId } = await adminApi('/auth/passkeys/options', { method: 'POST' });
      const response = await startRegistration({ optionsJSON: options });
      await adminApi('/auth/passkeys/verify', { method: 'POST', body: { challengeId, response } });
      toast('Face ID added. Next time, tap “Log in with Face ID”.');
      reload();
    } catch (e) {
      toast(e.name === 'NotAllowedError' ? 'Cancelled — Face ID was not added.' : e.name === 'InvalidStateError' ? 'This device is already added.' : e.message, 'error');
    } finally { setBusy(false); }
  };
  const remove = async (p) => {
    if (!confirm(`Remove Face ID for “${p.deviceName}”? You'll need your password + email code on that device.`)) return;
    try { await adminApi(`/auth/passkeys/${p._id}`, { method: 'DELETE' }); toast('Face ID removed'); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="adm-card">
      <h3>🔐 Face ID login</h3>
      <p className="adm-muted">Log in to the admin panel with Face ID, Touch ID, your fingerprint or Windows Hello — no password or email code needed. Only works on this website, and your face/fingerprint never leaves your device.</p>
      {supported ? <button className="adm-btn" onClick={add} disabled={busy}>{busy ? 'Waiting for your device…' : '+ Add Face ID on this device'}</button>
        : <p className="adm-warn">This browser doesn't support Face ID. Try Safari on iPhone or Chrome.</p>}
      {data?.passkeys?.length > 0 && (
        <table className="adm-table adm-faceid-table">
          <thead><tr><th>Device</th><th>Added</th><th>Last used</th><th /></tr></thead>
          <tbody>{data.passkeys.map((p) => (
            <tr key={p._id}>
              <td>{/iPhone|iPad|Android/.test(p.deviceName) ? '📱' : '💻'} {p.deviceName}{p.backedUp && <> <Badge tone="blue">synced</Badge></>}</td>
              <td>{fmtDate(p.createdAt)}</td><td>{p.lastUsedAt ? fmtAgo(p.lastUsedAt) : 'never'}</td>
              <td><button className="adm-btn ghost small" onClick={() => remove(p)}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

export function Account({ me, toast, onToken, onLogout }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const change = async (e) => {
    e.preventDefault();
    try { const d = await adminApi('/auth/password', { method: 'POST', body: { current: cur, next } }); onToken(d.token, d.admin); setCur(''); setNext(''); toast('Password changed. Other devices were logged out.'); }
    catch (er) { toast(er.message, 'error'); }
  };
  const all = async () => { try { await adminApi('/auth/logout-all', { method: 'POST' }); onLogout(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="adm-page">
      <div className="adm-card">
        <h3>{me.name}</h3>
        <p className="adm-muted">{me.email} · {me.role} · last login {fmtDate(me.lastLoginAt)} from {me.lastLoginIp || '—'}</p>
        {me.mustChangePassword && <p className="adm-warn">You're using a temporary password. Please change it now.</p>}
      </div>
      <form className="adm-card adm-form" onSubmit={change}>
        <h3>Change password</h3>
        <div className="adm-form-grid">
          <label>Current password<input type="password" value={cur} onChange={(e) => setCur(e.target.value)} required autoComplete="current-password" /></label>
          <label>New password<input type="password" value={next} onChange={(e) => setNext(e.target.value)} required autoComplete="new-password" placeholder="10+ chars, letter, number, symbol" /></label>
        </div>
        <button className="adm-btn">Change password</button>
      </form>
      <FaceIdCard toast={toast} />
      <div className="adm-card"><h3>Security</h3><p className="adm-muted">Sessions last 2 hours, end when you close the tab, and log out after 30 minutes without activity.</p><button className="adm-btn ghost" onClick={all}>Log out of all devices</button></div>
    </div>
  );
}
