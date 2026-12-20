// Help & support: open a ticket and chat with the support team. Styles: styles/panels.css
import { useEffect, useState } from 'react';
import { api } from '../api';
import { BackIcon } from './Icons';

const CATS = [['account', 'Account / login'], ['bug', 'Something is broken'], ['calls', 'Calls'], ['abuse', 'Abuse / safety'], ['feedback', 'Feedback / idea'], ['other', 'Other']];
const STATUS = { open: 'Waiting for support', pending: 'Support replied', closed: 'Closed' };
const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// Help & support: send a request to the Chat Net team and chat with them about it
export default function SupportPanel({ onClose, refreshKey }) {
  const [view, setView] = useState('list'); // list | new | ticket
  const [tickets, setTickets] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [form, setForm] = useState({ subject: '', category: 'other', text: '' });
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadList = () => api('/support/tickets').then((d) => setTickets(d.tickets)).catch((e) => setError(e.message));
  const openTicket = (id) => api(`/support/tickets/${id}`).then((d) => { setTicket(d.ticket); setView('ticket'); }).catch((e) => setError(e.message));

  useEffect(() => { loadList(); }, [refreshKey]);
  useEffect(() => { if (view === 'ticket' && ticket) openTicket(ticket._id); /* eslint-disable-next-line */ }, [refreshKey]);

  const create = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const d = await api('/support/tickets', { method: 'POST', body: form }); setForm({ subject: '', category: 'other', text: '' }); setTicket(d.ticket); setView('ticket'); loadList(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const send = async (e) => {
    e.preventDefault(); if (!reply.trim()) return; setBusy(true); setError('');
    try { const d = await api(`/support/tickets/${ticket._id}/reply`, { method: 'POST', body: { text: reply } }); setTicket(d.ticket); setReply(''); loadList(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const back = () => { setError(''); if (view === 'list') onClose(); else setView('list'); };

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={back} aria-label="Back"><BackIcon /></button>
        <h2>{view === 'new' ? 'Raise a concern' : view === 'ticket' ? ticket?.subject : 'Help & support'}</h2>
      </div>
      <div className="list support">
        {error && <div className="auth-error support-pad">{error}</div>}
        {view === 'list' && (
          <div className="support-pad">
            <div className="concern-hero"><span aria-hidden="true">🛟</span><div><strong>Something wrong?</strong><p>Raise a concern and the Chat Net team will reply right here.</p></div></div>
            <button className="btn-primary" onClick={() => setView('new')}>+ Raise a concern</button>
            <h3 className="support-h">Your concerns</h3>
            {!tickets ? <p className="empty-note">Loading…</p> : tickets.length === 0 ? <p className="empty-note">No concerns yet.</p> : tickets.map((t) => (
              <button key={t._id} className="support-item" onClick={() => openTicket(t._id)}>
                <strong>{t.subject}</strong>
                <small>{STATUS[t.status]} · {when(t.lastActivity)}</small>
                {t.unreadForUser && <span className="support-dot" aria-label="New reply" />}
              </button>
            ))}
          </div>
        )}
        {view === 'new' && (
          <form className="auth-form support-pad" onSubmit={create}>
            <label>Topic<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Subject<input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} maxLength={120} placeholder="e.g. I can't make video calls" required /></label>
            <label>Describe the problem<textarea rows={6} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} maxLength={4000} placeholder="What happened? What did you expect?" required /></label>
            <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send concern'}</button>
          </form>
        )}
        {view === 'ticket' && ticket && (
          <div className="support-pad">
            <p className="profile-note" style={{ margin: '0 0 10px' }}>{STATUS[ticket.status]}</p>
            <div className="support-thread">
              {ticket.messages.map((m, i) => (
                <div key={i} className={`support-msg ${m.from === 'user' ? 'me' : ''}`}>
                  <div><small>{m.from === 'user' ? 'You' : `${m.adminName || 'Support'} · Chat Net team`}</small><p>{m.text}</p><small>{when(m.at)}</small></div>
                </div>
              ))}
            </div>
            <form className="support-reply" onSubmit={send}>
              <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={4000} placeholder={ticket.status === 'closed' ? 'Write to reopen this request…' : 'Write a reply…'} />
              <button className="btn-primary" disabled={busy || !reply.trim()}>Send</button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
