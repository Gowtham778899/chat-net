import { useCallback, useEffect, useMemo, useState } from 'react';
import Avatar from '../components/Avatar';
import { adminApi, fmtAgo } from './adminApi';
import { Badge, Empty } from './ui';

const DURATIONS = [15, 30, 45, 60, 90, 120];
const JOIN_EARLY_MS = 15 * 60000;
const tz = { timeZone: 'Asia/Kolkata' };
const fmtTime = (d) => new Date(d).toLocaleTimeString('en-IN', { ...tz, hour: 'numeric', minute: '2-digit' });
const fmtDay = (d) => {
  const key = (x) => new Date(x).toLocaleDateString('en-CA', tz);
  const k = key(d);
  if (k === key(Date.now())) return 'Today';
  if (k === key(Date.now() + 86400000)) return 'Tomorrow';
  if (k === key(Date.now() - 86400000)) return 'Yesterday';
  return new Date(d).toLocaleDateString('en-IN', { ...tz, weekday: 'long', day: 'numeric', month: 'short' });
};
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', tz);
// <input type="datetime-local"> works in local time: convert both ways
const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const nextSlot = () => { const d = new Date(Date.now() + 30 * 60000); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0); return d; };

export function meetingPhase(m, now = Date.now()) {
  if (m.status === 'cancelled') return 'cancelled';
  if (m.status === 'ended') return 'ended';
  if (m.live) return 'live';
  const start = new Date(m.startsAt).getTime();
  const end = new Date(m.endsAt).getTime();
  if (now >= end) return 'past';
  if (now >= start) return 'now';
  if (start - now <= JOIN_EARLY_MS) return 'soon';
  return 'later';
}
const canJoin = (m) => ['live', 'now', 'soon'].includes(meetingPhase(m));

function PhaseBadge({ m }) {
  const p = meetingPhase(m);
  const mins = Math.max(1, Math.round((new Date(m.startsAt) - Date.now()) / 60000));
  if (p === 'live') return <Badge tone="green">Live · {m.liveMembers.length} in room</Badge>;
  if (p === 'now') return <Badge tone="blue">Happening now</Badge>;
  if (p === 'soon') return <Badge tone="yellow">Starts in {mins} min</Badge>;
  if (p === 'cancelled') return <Badge tone="red">Cancelled</Badge>;
  if (p === 'ended') return <Badge tone="grey">Ended</Badge>;
  if (p === 'past') return <Badge tone="grey">Finished</Badge>;
  return null;
}

function Faces({ people, max = 5 }) {
  return (
    <span className="mt-faces">
      {people.slice(0, max).map((p) => <span key={p._id} title={`${p.name} · ${p.role}`}><Avatar user={p} size={28} /></span>)}
      {people.length > max && <span className="mt-faces-more">+{people.length - max}</span>}
    </span>
  );
}

// ---------- schedule / edit form ----------
function MeetingForm({ me, initial, onClose, onSaved, toast }) {
  const editing = !!initial;
  const [team, setTeam] = useState(null);
  const [title, setTitle] = useState(initial?.title || '');
  const [when, setWhen] = useState(toLocalInput(initial?.startsAt || nextSlot()));
  const [duration, setDuration] = useState(initial?.durationMin || 30);
  const [agenda, setAgenda] = useState(initial?.agenda || '');
  const [picked, setPicked] = useState(new Set((initial?.attendees || []).map((a) => a._id)));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const organiser = initial?.createdBy?._id || me._id;

  useEffect(() => { adminApi('/meetings/team').then((d) => setTeam(d.team)).catch((e) => setError(e.message)); }, []);
  const list = (team || []).filter((a) => a._id !== organiser && (!q || `${a.name} ${a.email}`.toLowerCase().includes(q.toLowerCase())));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) return setError('Give the meeting a title.');
    const startsAt = new Date(when);
    if (Number.isNaN(startsAt.getTime())) return setError('Pick a date and time.');
    setBusy(true);
    try {
      const body = { title: title.trim(), startsAt: startsAt.toISOString(), durationMin: Number(duration), agenda, attendees: [...picked] };
      const d = editing ? await adminApi(`/meetings/${initial._id}`, { method: 'PATCH', body }) : await adminApi('/meetings', { method: 'POST', body });
      toast(editing ? 'Meeting updated. Attendees were notified.' : `Meeting scheduled. ${picked.size ? `${picked.size} invite${picked.size > 1 ? 's' : ''} sent.` : ''}`);
      onSaved(d.meeting);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="mt-drawer-back" onClick={onClose}>
      <form className="mt-drawer" onClick={(e) => e.stopPropagation()} onSubmit={submit} aria-label={editing ? 'Edit meeting' : 'Schedule a meeting'}>
        <header><h2>{editing ? 'Edit meeting' : 'Schedule a meeting'}</h2><button type="button" className="mt-x" onClick={onClose} aria-label="Close">✕</button></header>
        <div className="mt-drawer-body">
          <label className="mt-field"><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Weekly safety review" autoFocus /></label>
          <div className="mt-field-row">
            <label className="mt-field"><span>Date & time</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
            <label className="mt-field"><span>Duration</span>
              <select value={duration} onChange={(e) => setDuration(e.target.value)}>{DURATIONS.map((d) => <option key={d} value={d}>{d < 60 ? `${d} min` : `${d / 60} hr${d > 60 ? 's' : ''}`}</option>)}</select>
            </label>
          </div>
          <label className="mt-field"><span>Agenda</span><textarea rows={5} value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={4000} placeholder={'1. Open flags this week\n2. Support backlog\n3. Premium requests'} /></label>
          <div className="mt-field">
            <span>Invite the admin team <em>{picked.size} selected</em></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" />
            <div className="mt-pick">
              {!team ? <Empty>Loading team…</Empty> : list.length === 0 ? <Empty>No other admins found.</Empty> : list.map((a) => (
                <button type="button" key={a._id} className={`mt-pick-row ${picked.has(a._id) ? 'on' : ''}`} onClick={() => toggle(a._id)} aria-pressed={picked.has(a._id)}>
                  <Avatar user={a} size={32} />
                  <span><strong>{a.name}</strong><small>{a.email}</small></span>
                  <Badge tone={a.role === 'owner' ? 'blue' : a.role === 'admin' ? 'green' : 'grey'}>{a.role}</Badge>
                  <i className="mt-check" aria-hidden="true">{picked.has(a._id) ? '✓' : ''}</i>
                </button>
              ))}
            </div>
          </div>
          <p className="adm-muted mt-hint">Invited admins get a live pop-up here and an email invite. Everyone gets a reminder 10 minutes before it starts.</p>
          {error && <div className="adm-warn">{error}</div>}
        </div>
        <footer><button type="button" className="adm-btn ghost" onClick={onClose}>Cancel</button><button className="adm-btn" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Schedule & invite'}</button></footer>
      </form>
    </div>
  );
}

// ---------- list ----------
function MeetingCard({ m, go, onJoin }) {
  const start = new Date(m.startsAt);
  const p = meetingPhase(m);
  return (
    <div className={`mt-card ${p}`} onClick={() => go(`/meetings/${m._id}`)} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && go(`/meetings/${m._id}`)}>
      <div className="mt-date">
        <small>{start.toLocaleDateString('en-IN', { ...tz, month: 'short' })}</small>
        <b>{start.toLocaleDateString('en-IN', { ...tz, day: 'numeric' })}</b>
      </div>
      <div className="mt-card-main">
        <div className="mt-card-top"><strong className={p === 'cancelled' ? 'struck' : ''}>{m.title}</strong><PhaseBadge m={m} /></div>
        <div className="mt-card-meta">
          <span className="mt-tnum">{fmtTime(m.startsAt)} – {fmtTime(m.endsAt)}</span>
          <span>· {m.durationMin} min</span>
          <span>· by {m.createdBy?.name}</span>
        </div>
        {m.agenda && <p className="mt-card-agenda">{m.agenda.split('\n')[0]}</p>}
      </div>
      <div className="mt-card-side">
        <Faces people={[m.createdBy, ...m.attendees].filter(Boolean)} />
        {canJoin(m) && <button className="adm-btn small" onClick={(e) => { e.stopPropagation(); onJoin(m); }}>{p === 'live' ? 'Join now' : 'Join'}</button>}
      </div>
    </div>
  );
}

export function Meetings({ go, toast, me, socket, onJoin, query }) {
  const [scope, setScope] = useState(query?.get('scope') || 'upcoming');
  const [mine, setMine] = useState(false);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(false);
  const [, tick] = useState(0);

  const load = useCallback(() => {
    setError('');
    adminApi(`/meetings?scope=${scope}${mine ? '&mine=1' : ''}`).then((d) => setList(d.meetings)).catch((e) => setError(e.message));
  }, [scope, mine]);
  useEffect(() => { setList(null); load(); }, [load]);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!socket) return;
    const evs = ['meeting:invite', 'meeting:updated', 'meeting:cancelled', 'meeting:live', 'meeting:idle'];
    evs.forEach((e) => socket.on(e, load));
    return () => evs.forEach((e) => socket.off(e, load));
  }, [socket, load]);

  const groups = useMemo(() => {
    if (!list) return [];
    const live = list.filter((m) => ['live', 'now'].includes(meetingPhase(m)) && scope === 'upcoming');
    const rest = list.filter((m) => !live.includes(m));
    const by = new Map();
    rest.forEach((m) => { const k = dayKey(m.startsAt); if (!by.has(k)) by.set(k, { label: fmtDay(m.startsAt), items: [] }); by.get(k).items.push(m); });
    return [...(live.length ? [{ label: 'Happening now', items: live, live: true }] : []), ...by.values()];
  }, [list, scope]);

  const stats = useMemo(() => {
    if (!list || scope !== 'upcoming') return null;
    const today = list.filter((m) => dayKey(m.startsAt) === dayKey(Date.now())).length;
    const week = list.filter((m) => new Date(m.startsAt) - Date.now() < 7 * 86400000).length;
    const openActions = list.reduce((n, m) => n + m.actions.filter((a) => !a.done).length, 0);
    return { today, week, live: list.filter((m) => m.live).length, openActions };
  }, [list, scope]);

  return (
    <div className="adm-page">
      <div className="adm-toolbar">
        <div className="adm-seg">
          {[['upcoming', 'Upcoming'], ['past', 'Past'], ['cancelled', 'Cancelled']].map(([k, v]) => <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{v}</button>)}
        </div>
        {me.role === 'owner' && (
          <div className="adm-seg"><button className={!mine ? 'on' : ''} onClick={() => setMine(false)}>All meetings</button><button className={mine ? 'on' : ''} onClick={() => setMine(true)}>Only mine</button></div>
        )}
        <button className="adm-btn adm-right" onClick={() => setForm(true)}>＋ Schedule meeting</button>
      </div>

      {stats && (
        <div className="adm-stats mt-stats">
          <div className="adm-stat"><span>Today</span><strong>{stats.today}</strong><small>meetings</small></div>
          <div className="adm-stat green"><span>Live now</span><strong>{stats.live}</strong><small>rooms open</small></div>
          <div className="adm-stat"><span>Next 7 days</span><strong>{stats.week}</strong><small>scheduled</small></div>
          <div className={`adm-stat ${stats.openActions ? 'orange' : ''}`}><span>Open action items</span><strong>{stats.openActions}</strong><small>across upcoming</small></div>
        </div>
      )}

      {error ? <Empty>{error}</Empty> : !list ? (
        <div className="mt-list">{[0, 1, 2].map((i) => <div key={i} className="mt-card skeleton" style={{ height: 92 }} />)}</div>
      ) : list.length === 0 ? (
        <div className="adm-card mt-empty">
          <div className="mt-empty-ic">📅</div>
          <h3>{scope === 'upcoming' ? 'No upcoming meetings' : scope === 'past' ? 'No past meetings yet' : 'No cancelled meetings'}</h3>
          <p className="adm-muted">Schedule a meeting with the admin team: pick a time, add an agenda and invite people. They get a pop-up and an email.</p>
          {scope === 'upcoming' && <button className="adm-btn" onClick={() => setForm(true)}>＋ Schedule meeting</button>}
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.label} className="mt-group">
            <h4 className={g.live ? 'live' : ''}>{g.live && <span className="mt-live-dot" />}{g.label}</h4>
            <div className="mt-list">{g.items.map((m) => <MeetingCard key={m._id} m={m} go={go} onJoin={onJoin} />)}</div>
          </section>
        ))
      )}
      {form && <MeetingForm me={me} toast={toast} onClose={() => setForm(false)} onSaved={(m) => { setForm(false); go(`/meetings/${m._id}`); }} />}
    </div>
  );
}

// ---------- detail ----------
export function MeetingDetail({ id, go, toast, me, socket, onJoin, inRoom }) {
  const [m, setM] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(false);
  const [notes, setNotes] = useState('');
  const [notesDirty, setNotesDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aText, setAText] = useState('');
  const [aOwner, setAOwner] = useState('');
  const [aDue, setADue] = useState('');

  const apply = useCallback((meeting) => { setM(meeting); setNotes((n) => (notesDirty ? n : meeting.notes || '')); }, [notesDirty]);
  const load = useCallback(() => adminApi(`/meetings/${id}`).then((d) => apply(d.meeting)).catch((e) => setError(e.message)), [id, apply]);
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!socket) return;
    const on = (x) => (x?._id === id || x?.meeting?._id === id || x?.id === id) && load();
    const evs = ['meeting:updated', 'meeting:cancelled', 'meeting:live', 'meeting:idle', 'meeting:action', 'mt:notes', 'mt:state'];
    evs.forEach((e) => socket.on(e, on));
    return () => evs.forEach((e) => socket.off(e, on));
  }, [socket, id, load]);

  if (error) return <div className="adm-page"><button className="adm-back" onClick={() => go('/meetings')}>← All meetings</button><Empty>{error}</Empty></div>;
  if (!m) return <div className="adm-page"><div className="adm-card skeleton" style={{ height: 160 }} /></div>;

  const p = meetingPhase(m);
  const everyone = [m.createdBy, ...m.attendees].filter(Boolean);
  const inLive = new Set(m.liveMembers.map((x) => x.adminId));
  const act = async (path, opts, msg) => { try { const d = await adminApi(path, opts); apply(d.meeting); if (msg) toast(msg); } catch (e) { toast(e.message, 'error'); } };

  const saveNotes = async () => { setSaving(true); await act(`/meetings/${id}/notes`, { method: 'PUT', body: { notes } }, 'Notes saved.'); setNotesDirty(false); setSaving(false); };
  const addAction = async (e) => {
    e.preventDefault();
    if (!aText.trim()) return;
    await act(`/meetings/${id}/actions`, { method: 'POST', body: { text: aText.trim(), owner: aOwner || undefined, due: aDue || undefined } });
    setAText(''); setAOwner(''); setADue('');
  };
  const cancel = () => confirm(`Cancel “${m.title}”? Everyone invited will be told.`) && act(`/meetings/${id}/cancel`, { method: 'POST' }, 'Meeting cancelled. Attendees were notified.');
  const end = () => confirm('End this meeting for everyone? The room closes and the meeting moves to Past.') && act(`/meetings/${id}/end`, { method: 'POST' }, 'Meeting ended.');
  const doneCount = m.actions.filter((a) => a.done).length;

  return (
    <div className="adm-page">
      <button className="adm-back" onClick={() => go('/meetings')}>← All meetings</button>

      <div className={`adm-card mt-hero ${p}`}>
        <div className="mt-hero-main">
          <div className="mt-hero-badges"><PhaseBadge m={m} />{m.canManage && <Badge tone="blue">Organiser</Badge>}</div>
          <h2 className={p === 'cancelled' ? 'struck' : ''}>{m.title}</h2>
          <div className="mt-hero-meta">
            <span>🗓️ {fmtDay(m.startsAt)}, <span className="mt-tnum">{fmtTime(m.startsAt)} – {fmtTime(m.endsAt)}</span> IST</span>
            <span>⏱️ {m.durationMin} min</span>
            <span>👤 Organised by {m.createdBy?.name}</span>
          </div>
        </div>
        <div className="mt-hero-actions">
          {m.status === 'scheduled' && (inRoom
            ? <button className="adm-btn" onClick={() => onJoin(m)}>Return to room</button>
            : <button className="adm-btn" onClick={() => onJoin(m)} disabled={!canJoin(m) && !m.canManage} title={canJoin(m) || m.canManage ? '' : 'The room opens 15 minutes before the start time'}>{p === 'live' ? `Join now · ${m.liveMembers.length} inside` : 'Join room'}</button>)}
          {m.canManage && m.status === 'scheduled' && <button className="adm-btn ghost" onClick={() => setEdit(true)}>Edit</button>}
          {m.canManage && m.status === 'scheduled' && (p === 'live' || p === 'now' || p === 'past') && <button className="adm-btn ghost" onClick={end}>End meeting</button>}
          {m.canManage && m.status === 'scheduled' && <span className="adm-actions"><button className="danger ghost" onClick={cancel}>Cancel meeting</button></span>}
        </div>
      </div>

      <div className="mt-detail-grid">
        <div className="mt-col">
          <div className="adm-card">
            <h3>Agenda</h3>
            {m.agenda ? <p className="mt-pre">{m.agenda}</p> : <p className="adm-muted">No agenda yet.{m.canManage ? ' Use Edit to add one.' : ''}</p>}
          </div>
          <div className="adm-card">
            <div className="mt-card-head"><h3>Meeting notes</h3><small className="adm-muted">{m.notesUpdatedAt ? `Last saved by ${m.notesUpdatedBy?.name || 'someone'} · ${fmtAgo(m.notesUpdatedAt)}` : 'Anyone in the meeting can write here'}</small></div>
            <textarea className="mt-notes" value={notes} onChange={(e) => { setNotes(e.target.value); setNotesDirty(true); }} disabled={m.status === 'cancelled'}
              placeholder={'Minutes, decisions and discussion points…\n\nTip: keep follow-ups in Action items so they have an owner and a due date.'} />
            <div className="mt-notes-foot">
              {notesDirty && <span className="adm-muted">Unsaved changes</span>}
              <button className="adm-btn" onClick={saveNotes} disabled={!notesDirty || saving || m.status === 'cancelled'}>{saving ? 'Saving…' : 'Save notes'}</button>
            </div>
          </div>
        </div>

        <div className="mt-col">
          <div className="adm-card">
            <div className="mt-card-head"><h3>Attendees</h3><small className="adm-muted">{everyone.length} people</small></div>
            <div className="mt-people">
              {everyone.map((a) => (
                <div key={a._id} className="mt-person">
                  <Avatar user={a} size={34} online={inLive.has(a._id)} />
                  <span><strong>{a.name}{a._id === me._id ? ' (you)' : ''}</strong><small>{a.email}</small></span>
                  {a._id === m.createdBy?._id ? <Badge tone="blue">organiser</Badge> : <Badge tone="grey">{a.role}</Badge>}
                  {inLive.has(a._id) && <Badge tone="green">in room</Badge>}
                </div>
              ))}
            </div>
          </div>

          <div className="adm-card">
            <div className="mt-card-head"><h3>Action items</h3><small className="adm-muted">{doneCount}/{m.actions.length} done</small></div>
            {m.actions.length > 0 && <div className="mt-progress" aria-hidden="true"><i style={{ width: `${(doneCount / m.actions.length) * 100}%` }} /></div>}
            <div className="mt-actions-list">
              {m.actions.length === 0 && <p className="adm-muted">Nothing yet. Add follow-ups with an owner and a due date.</p>}
              {m.actions.map((a) => {
                const overdue = a.due && !a.done && new Date(a.due) < new Date();
                return (
                  <div key={a._id} className={`mt-action ${a.done ? 'done' : ''}`}>
                    <button className={`mt-tick ${a.done ? 'on' : ''}`} onClick={() => act(`/meetings/${id}/actions/${a._id}`, { method: 'PATCH', body: { done: !a.done } })} aria-label={a.done ? 'Mark as not done' : 'Mark as done'}>{a.done ? '✓' : ''}</button>
                    <div className="mt-action-body">
                      <span>{a.text}</span>
                      <small>
                        {a.owner ? <>👤 {a.owner.name}</> : 'No owner'}
                        {a.due && <span className={overdue ? 'overdue' : ''}> · due {new Date(a.due).toLocaleDateString('en-IN', { ...tz, day: 'numeric', month: 'short' })}{overdue ? ' (overdue)' : ''}</span>}
                      </small>
                    </div>
                    <button className="mt-del" onClick={() => confirm('Delete this action item?') && act(`/meetings/${id}/actions/${a._id}`, { method: 'DELETE' })} aria-label="Delete action item">✕</button>
                  </div>
                );
              })}
            </div>
            {m.status !== 'cancelled' && (
              <form className="mt-add-action" onSubmit={addAction}>
                <input value={aText} onChange={(e) => setAText(e.target.value)} placeholder="Add an action item…" maxLength={300} />
                <div className="mt-add-row">
                  <select value={aOwner} onChange={(e) => setAOwner(e.target.value)} aria-label="Owner"><option value="">No owner</option>{everyone.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select>
                  <input type="date" value={aDue} onChange={(e) => setADue(e.target.value)} aria-label="Due date" />
                  <button className="adm-btn" disabled={!aText.trim()}>Add</button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
      {edit && <MeetingForm me={me} initial={m} toast={toast} onClose={() => setEdit(false)} onSaved={(x) => { setEdit(false); apply(x); }} />}
    </div>
  );
}
