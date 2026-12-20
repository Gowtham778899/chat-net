// Study tab: streak, Study Buddy (AI tutor), homework & exams, focus timer, lecture notes, study rooms list.
// Styles: styles/study.css
import { useEffect, useMemo, useRef, useState } from 'react';
import { SubPanel } from './AccountPanels';
import Avatar from './Avatar';
import { BackIcon } from './Icons';
import { api } from '../api';
import { shrinkImage, whenText } from '../utils';
import { isPremium, PremiumBadge } from './Premium';
import { QuizzesPanel } from './Quiz';
import { toLocalInput } from './ScheduleDialog';

// ---------------- little helpers ----------------
export function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18, 0.36].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = [660, 880, 990][i]; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.32);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch { /* no sound available */ }
}
export function notifyBrowser(title, body) {
  try { if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') new Notification(title, { body, icon: '/icon-512.png' }); } catch { /* ignore */ }
}
const askNotify = () => { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignore */ } };
export const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const minsText = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`);

// Simple text formatting for AI answers: **bold**, bullet lines, numbered lines
export function RichText({ text }) {
  return (
    <div className="rich">
      {String(text).split('\n').map((line, i) => {
        const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith('**') && p.endsWith('**') ? <b key={j}>{p.slice(2, -2)}</b> : p));
        if (!line.trim()) return <br key={i} />;
        const bullet = /^\s*[-•*]\s+/.test(line);
        return <p key={i} className={bullet ? 'li' : /^\s*\d+[.)]\s/.test(line) ? 'ol' : /^answer:/i.test(line.trim()) ? 'ans' : ''}>{bullet ? parts.map((p, j) => (j === 0 && typeof p === 'string' ? p.replace(/^\s*[-•*]\s+/, '') : p)) : parts}</p>;
      })}
    </div>
  );
}

// ================= Study hub =================
export default function StudyPanel({ me, conversations, onClose, onJoinRoom, initialSub }) {
  const [sub, setSub] = useState(initialSub || null);
  const [data, setData] = useState(null);
  const load = () => api('/study/stats').then(setData).catch(() => {});
  useEffect(() => { if (!sub) load(); }, [sub]);
  useEffect(() => { if (initialSub) setSub(initialSub); }, [initialSub]);
  const back = () => setSub(null);
  const common = { me, onBack: back };
  if (sub === 'buddy') return <BuddyPanel {...common} />;
  if (sub === 'quizzes') return <QuizzesPanel {...common} conversations={conversations} />;
  if (sub === 'tasks') return <TasksPanel {...common} />;
  if (sub === 'timer') return <TimerPanel {...common} />;
  if (sub === 'lectures') return <LecturesPanel {...common} onQuiz={() => setSub('quizzes')} />;
  if (sub === 'rooms') return <RoomsPanel {...common} conversations={conversations} onJoinRoom={onJoinRoom} />;

  const s = data?.stats; const u = data?.usage; const premium = isPremium(me);
  const maxWeek = Math.max(30, ...(s?.week || []).map((d) => d.minutes));
  const TILES = [
    ['buddy', '🤖', 'Study Buddy', premium ? 'Unlimited doubts' : `${u ? Math.max(0, u.studyAI.limit - u.studyAI.used) : 5} free today`],
    ['quizzes', '🧠', 'Quizzes & flashcards', premium ? 'From notes, PDFs, chats' : '1 free a day'],
    ['tasks', '📅', 'Homework & exams', 'Deadlines + reminders'],
    ['timer', '⏱️', 'Focus timer', 'Pomodoro · builds your streak'],
    ['rooms', '🎥', 'Study rooms', premium ? 'Group video + timer' : 'Premium to host · join free'],
    ['lectures', '🎙️', 'Lecture notes', premium ? 'Recording → notes' : 'Premium'],
  ];
  return (
    <div className="panel study">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Study {premium && <PremiumBadge small />}</h2>
      </div>
      <div className="list profile account">
        <div className="st-streak">
          <div className="st-flame">🔥<b>{s?.streak ?? 0}</b></div>
          <div className="st-streak-body">
            <strong>{s?.streak ? `${s.streak}-day streak` : 'Start a streak'}</strong>
            <small>{s ? `Today ${minsText(s.today)} · best ${s.best} days · 25+ min a day keeps it going` : 'Study 25 minutes today'}</small>
            <div className="st-week">
              {(s?.week || Array.from({ length: 7 }, () => ({ minutes: 0, day: '' }))).map((d, i) => (
                <i key={i} title={`${d.day}: ${d.minutes} min`} className={d.minutes >= 25 ? 'hit' : ''}><b style={{ height: `${Math.max(6, (d.minutes / maxWeek) * 100)}%` }} /></i>
              ))}
            </div>
          </div>
        </div>
        {!premium && (
          <button className="st-upsell" onClick={() => window.dispatchEvent(new CustomEvent('chatnet:nav', { detail: { view: 'profile', sub: 'premium' } }))}>
            <span>✨</span><div><strong>Go Premium · ₹9/month</strong><small>Unlimited Study Buddy, lecture notes, study rooms, documents…</small></div><i>›</i>
          </button>
        )}
        <div className="st-tiles">
          {TILES.map(([id, ic, t, d]) => (
            <button key={id} className="st-tile" onClick={() => setSub(id)}>
              <span className="st-ic">{ic}</span><strong>{t}</strong><small>{d}</small>
            </button>
          ))}
        </div>
        {data?.next?.length > 0 && (
          <div className="acc-card pad">
            <p className="tool-label">Coming up</p>
            {data.next.map((t) => <TaskLine key={t._id} t={t} compact />)}
            <button className="link-btn" onClick={() => setSub('tasks')}>All homework & exams ›</button>
          </div>
        )}
        {data && !data.ai && <p className="profile-note">ℹ️ AI study tools need the AI key on the server. The tracker, timer and rooms work without it.</p>}
      </div>
    </div>
  );
}

// ================= Study Buddy =================
const MODES = [['explain', '💡 Explain'], ['steps', '🪜 Step by step'], ['hint', '🔎 Just a hint'], ['quiz', '❓ Quiz me']];
export function BuddyPanel({ me, onBack }) {
  const KEY = `chatnet_buddy_${me._id}`;
  const [thread, setThread] = useState(() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } });
  const [text, setText] = useState('');
  const [mode, setMode] = useState('explain');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState(null);
  const fileRef = useRef(null);
  const endRef = useRef(null);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(thread.slice(-40))); } catch { /* full */ } }, [thread, KEY]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [thread.length, busy]);
  const ask = async (e) => {
    e?.preventDefault();
    const q = text.trim();
    if ((!q && !photo) || busy) return;
    const form = new FormData();
    form.append('question', q); form.append('mode', mode);
    form.append('history', JSON.stringify(thread.slice(-10).map(({ role, text: t }) => ({ role, text: t }))));
    if (photo) form.append('image', photo.file, 'question.jpg');
    const mine = { role: 'me', text: q || '📷 (photo of the question)', photo: photo?.url, mode };
    setThread((t) => [...t, mine]); setText(''); setPhoto(null); setBusy(true); setError('');
    try {
      const d = await api('/study/ask', { method: 'POST', form });
      setThread((t) => [...t, { role: 'ai', text: d.answer }]);
      setLeft(d.premium ? null : d.left);
    } catch (err) {
      setThread((t) => t.slice(0, -1)); setText(q);
      if (!err.upgrade) setError(err.message);
    } finally { setBusy(false); }
  };
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const small = await shrinkImage(f, 1600, 0.85);
    setPhoto({ file: small, url: URL.createObjectURL(small) });
  };
  return (
    <SubPanel title="🤖 Study Buddy" onBack={onBack}>
      <div className="bd-thread">
        {thread.length === 0 && (
          <div className="bd-empty">
            <span>🤖</span>
            <strong>Stuck on something?</strong>
            <small>Type your doubt or snap a photo of the question. Pick “Step by step” for maths, “Just a hint” if you want to solve it yourself.</small>
            <div className="chip-row">
              {['Explain Newton’s 3rd law with an example', 'Solve: 2x + 7 = 19', 'Difference between mitosis and meiosis'].map((s) => <button key={s} onClick={() => setText(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {thread.map((m, i) => (
          <div key={i} className={`bd-msg ${m.role}`}>
            {m.photo && <img src={m.photo} alt="" />}
            {m.role === 'ai' ? <RichText text={m.text} /> : <p>{m.text}</p>}
            {m.role === 'ai' && <button className="bd-copy" onClick={() => navigator.clipboard?.writeText(m.text)} aria-label="Copy">⧉</button>}
          </div>
        ))}
        {busy && <div className="bd-msg ai"><div className="ai-loading"><span /><span /><span /> Thinking…</div></div>}
        <div ref={endRef} />
      </div>
      <div className="bd-compose">
        <div className="chip-row mode">{MODES.map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div>
        {photo && <div className="bd-photo"><img src={photo.url} alt="" /><button onClick={() => setPhoto(null)} aria-label="Remove photo">✕</button></div>}
        {error && <div className="auth-error">{error}</div>}
        <form onSubmit={ask}>
          <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Photo of the question" title="Photo of the question">📷</button>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
          <textarea rows={1} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) ask(e); }} placeholder="Ask your doubt…" />
          <button className="send-btn" disabled={busy || (!text.trim() && !photo)} aria-label="Ask">➤</button>
        </form>
        <div className="bd-foot">
          {left != null && <small>{left} free question{left === 1 ? '' : 's'} left today</small>}
          {thread.length > 0 && <button className="link-btn" onClick={() => { if (confirm('Clear this conversation?')) setThread([]); }}>Clear</button>}
        </div>
      </div>
    </SubPanel>
  );
}

// ================= Homework & exams =================
const KINDS = [['homework', '📘 Homework'], ['assignment', '📝 Assignment'], ['exam', '🎯 Exam'], ['project', '🧪 Project'], ['other', '📌 Other']];
const KIND_IC = Object.fromEntries(KINDS.map(([k, l]) => [k, l.split(' ')[0]]));
function dueText(due) {
  const ms = new Date(due) - Date.now();
  const days = Math.round(ms / 86400e3);
  if (ms < 0) return Math.abs(days) >= 1 ? `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} late` : 'Overdue';
  if (ms < 86400e3) return `Due ${whenText(due)}`;
  return `In ${days} day${days === 1 ? '' : 's'} · ${whenText(due)}`;
}
function TaskLine({ t, compact, onToggle, onDelete }) {
  const late = !t.done && new Date(t.due) < new Date();
  return (
    <div className={`tk ${t.done ? 'done' : ''} ${late ? 'late' : ''} ${t.kind === 'exam' ? 'exam' : ''}`}>
      {onToggle ? <button className="tk-box" onClick={() => onToggle(t)} aria-label={t.done ? 'Mark as not done' : 'Mark as done'}>{t.done ? '✓' : ''}</button> : <span className="tk-ic">{KIND_IC[t.kind]}</span>}
      <div className="tk-body">
        <strong>{t.title}</strong>
        <small>{[t.subject, !compact && t.kind !== 'homework' ? t.kind : null].filter(Boolean).join(' · ')}{t.subject || (!compact && t.kind !== 'homework') ? ' · ' : ''}{dueText(t.due)}{t.remindAt && !t.done && new Date(t.remindAt) > new Date() ? ' · 🔔' : ''}</small>
      </div>
      {t.kind === 'exam' && !t.done && !late && <span className="tk-count">{Math.max(0, Math.ceil((new Date(t.due) - Date.now()) / 86400e3))}d</span>}
      {onDelete && <button className="tk-x" onClick={() => onDelete(t)} aria-label="Delete">✕</button>}
    </div>
  );
}
const REMIND = [['', 'No reminder'], ['60', '1 hour before'], ['1440', '1 day before'], ['morning', 'Morning of (8 am)']];
export function TasksPanel({ onBack }) {
  const [tasks, setTasks] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return { title: '', subject: '', kind: 'homework', due: d, remind: '1440' }; });
  const [error, setError] = useState('');
  const [showDone, setShowDone] = useState(false);
  const load = () => api('/study/tasks').then((d) => setTasks(d.tasks)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const remindAt = () => {
    if (!form.remind) return null;
    if (form.remind === 'morning') { const d = new Date(form.due); d.setHours(8, 0, 0, 0); return d; }
    return new Date(form.due.getTime() - Number(form.remind) * 60000);
  };
  const add = async (e) => {
    e.preventDefault(); setError('');
    askNotify();
    try {
      await api('/study/tasks', { method: 'POST', body: { title: form.title, subject: form.subject, kind: form.kind, due: form.due.toISOString(), remindAt: remindAt()?.toISOString() || null } });
      setForm((f) => ({ ...f, title: '' })); setAdding(false); load();
    } catch (err) { if (!err.upgrade) setError(err.message); }
  };
  const toggle = async (t) => { setTasks((ts) => ts.map((x) => (x._id === t._id ? { ...x, done: !t.done } : x))); try { await api(`/study/tasks/${t._id}`, { method: 'PATCH', body: { done: !t.done } }); } catch (e) { setError(e.message); load(); } };
  const del = async (t) => { if (!confirm(`Delete “${t.title}”?`)) return; await api(`/study/tasks/${t._id}`, { method: 'DELETE' }).catch(() => {}); load(); };
  const open = (tasks || []).filter((t) => !t.done);
  const late = open.filter((t) => new Date(t.due) < new Date());
  const upcoming = open.filter((t) => new Date(t.due) >= new Date());
  const done = (tasks || []).filter((t) => t.done);
  return (
    <SubPanel title="📅 Homework & exams" onBack={onBack}>
      {!adding ? (
        <button className="btn-primary st-add" onClick={() => setAdding(true)}>＋ Add homework or exam</button>
      ) : (
        <form className="acc-card pad" onSubmit={add}>
          <input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="What is it? e.g. Chapter 4 exercises" autoFocus />
          <div className="chip-row">{KINDS.map(([k, l]) => <button type="button" key={k} className={form.kind === k ? 'on' : ''} onClick={() => setForm({ ...form, kind: k })}>{l}</button>)}</div>
          <input value={form.subject} maxLength={40} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Subject (optional)" />
          <label className="pad-label">Due
            <input type="datetime-local" value={toLocalInput(form.due)} onChange={(e) => e.target.value && setForm({ ...form, due: new Date(e.target.value) })} />
          </label>
          <label className="pad-label">Reminder
            <select value={form.remind} onChange={(e) => setForm({ ...form, remind: e.target.value })}>{REMIND.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          {error && <div className="auth-error">{error}</div>}
          <div className="st-row"><button type="button" className="link-btn" onClick={() => setAdding(false)}>Cancel</button><button className="btn-primary small" disabled={!form.title.trim()}>Save</button></div>
          <p className="ai-note">Reminders pop up in Chat Net (and as a notification if you allow it) while the app is open.</p>
        </form>
      )}
      {!adding && error && <div className="auth-error acc-pad">{error}</div>}
      {!tasks ? <p className="empty-note">Loading…</p> : tasks.length === 0 ? <p className="empty-note">Nothing yet. Add your homework, assignments and exam dates and Chat Net will remind you.</p> : (
        <>
          {late.length > 0 && <div className="acc-card pad"><p className="tool-label late">Overdue</p>{late.map((t) => <TaskLine key={t._id} t={t} onToggle={toggle} onDelete={del} />)}</div>}
          {upcoming.length > 0 && <div className="acc-card pad"><p className="tool-label">Upcoming</p>{upcoming.map((t) => <TaskLine key={t._id} t={t} onToggle={toggle} onDelete={del} />)}</div>}
          {done.length > 0 && (
            <div className="acc-card pad">
              <button className="link-btn" onClick={() => setShowDone((v) => !v)}>{showDone ? '▾' : '▸'} Done ({done.length})</button>
              {showDone && done.map((t) => <TaskLine key={t._id} t={t} onToggle={toggle} onDelete={del} />)}
            </div>
          )}
        </>
      )}
    </SubPanel>
  );
}

// ================= Focus timer (Pomodoro) =================
const TKEY = 'chatnet_timer';
const readTimer = () => { try { return JSON.parse(localStorage.getItem(TKEY)) || null; } catch { return null; } };
export function TimerPanel({ onBack }) {
  const [t, setT] = useState(() => readTimer() || { focus: 25, brk: 5, phase: 'idle', round: 0 });
  const [now, setNow] = useState(Date.now());
  const [stats, setStats] = useState(null);
  const save = (next) => { setT(next); localStorage.setItem(TKEY, JSON.stringify(next)); };
  useEffect(() => { api('/study/stats').then((d) => setStats(d.stats)).catch(() => {}); }, []);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(i); }, []);
  // Phase finished (also catches up if the panel was closed)
  useEffect(() => {
    if (!t.running || now < t.endsAt) return;
    if (t.phase === 'focus') {
      api('/study/log', { method: 'POST', body: { minutes: t.focus } }).then((d) => setStats(d.stats)).catch(() => {});
      chime(); notifyBrowser('Focus round done 🎉', `Take a ${t.brk}-minute break.`);
      save({ ...t, phase: 'break', endsAt: Date.now() + t.brk * 60000, running: true });
    } else {
      chime(); notifyBrowser('Break over', 'Ready for the next focus round?');
      save({ ...t, phase: 'idle', running: false, endsAt: undefined, left: undefined });
    }
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = () => { askNotify(); save(t.left ? { ...t, running: true, endsAt: Date.now() + t.left, left: undefined } : { ...t, phase: 'focus', running: true, endsAt: Date.now() + t.focus * 60000, round: (t.round || 0) + 1 }); };
  const pause = () => save({ ...t, running: false, left: Math.max(0, t.endsAt - Date.now()) });
  const reset = () => save({ focus: t.focus, brk: t.brk, phase: 'idle', round: 0 });
  const setLen = (focus) => t.phase === 'idle' && save({ ...t, focus, brk: focus === 50 ? 10 : 5 });
  const total = (t.phase === 'break' ? t.brk : t.focus) * 60000;
  const left = t.running ? t.endsAt - now : t.left ?? total;
  const pct = t.phase === 'idle' ? 0 : 1 - left / total;
  return (
    <SubPanel title="⏱️ Focus timer" onBack={onBack}>
      <div className={`tm ${t.phase}`}>
        <div className="tm-ring" style={{ '--p': pct }}>
          <div className="tm-inner">
            <small>{t.phase === 'focus' ? `Focus · round ${t.round}` : t.phase === 'break' ? 'Break' : 'Ready'}</small>
            <b>{mmss(left)}</b>
          </div>
        </div>
        <div className="chip-row center">
          {[25, 50].map((m) => <button key={m} disabled={t.phase !== 'idle'} className={t.focus === m ? 'on' : ''} onClick={() => setLen(m)}>{m} / {m === 50 ? 10 : 5} min</button>)}
        </div>
        <div className="tm-btns">
          {t.running ? <button className="btn-primary" onClick={pause}>Pause</button> : <button className="btn-primary" onClick={start}>{t.left ? 'Resume' : t.phase === 'break' ? 'Start break' : 'Start focus'}</button>}
          {t.phase !== 'idle' && <button className="link-btn" onClick={reset}>Reset</button>}
        </div>
        <p className="ai-note center">Every finished focus round counts towards your streak. Tip: turn on 🎯 Focus mode in Profile so chats don’t distract you.</p>
      </div>
      {stats && (
        <div className="acc-card pad tm-stats">
          <div><b>{minsText(stats.today)}</b><small>today</small></div>
          <div><b>🔥 {stats.streak}</b><small>day streak</small></div>
          <div><b>{minsText(stats.week.reduce((a, d) => a + d.minutes, 0))}</b><small>this week</small></div>
        </div>
      )}
    </SubPanel>
  );
}

// ================= Lecture notes =================
export function LecturesPanel({ me, onBack, onQuiz }) {
  const [notes, setNotes] = useState(null);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const fileRef = useRef(null);
  const load = () => api('/study/lectures').then((d) => setNotes(d.notes)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const upload = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return setError('Recordings must be under 20 MB (about an hour of MP3 at low quality).');
    const form = new FormData(); form.append('audio', f); form.append('title', title || f.name.replace(/\.[^.]+$/, ''));
    setBusy(true); setError('');
    try { const d = await api('/study/lectures', { method: 'POST', form }); setTitle(''); setOpen(d.note); load(); }
    catch (err) { if (!err.upgrade) setError(err.message); } finally { setBusy(false); }
  };
  const view = async (n) => { try { setOpen((await api(`/study/lectures/${n._id}`)).note); } catch (e) { setError(e.message); } };
  const makeQuiz = async () => {
    setBusy(true); setError('');
    const form = new FormData(); form.append('lecture', open._id);
    try { await api('/study/sets', { method: 'POST', form }); onQuiz(); }
    catch (err) { if (!err.upgrade) setError(err.message); } finally { setBusy(false); }
  };
  if (open) {
    return (
      <SubPanel title="🎙️ Lecture note" onBack={() => setOpen(null)}>
        <div className="acc-card pad">
          <strong className="ln-title">{open.title}</strong>
          <p className="tool-label">Key points</p>
          <ul className="ln-sum">{(open.summary || []).map((s, i) => <li key={i}>{s}</li>)}</ul>
          <div className="st-row">
            <button className="btn-primary small" disabled={busy} onClick={makeQuiz}>{busy ? 'Making…' : '🧠 Make a quiz'}</button>
            <button className="link-btn" onClick={() => navigator.clipboard?.writeText(`${open.title}\n\n${(open.summary || []).map((s) => `• ${s}`).join('\n')}\n\n${open.transcript}`)}>Copy all</button>
          </div>
          {error && <div className="auth-error">{error}</div>}
        </div>
        <div className="acc-card pad">
          <p className="tool-label">Full transcript</p>
          <p className="ln-text">{open.transcript}</p>
        </div>
      </SubPanel>
    );
  }
  return (
    <SubPanel title="🎙️ Lecture notes" onBack={onBack}>
      <div className="acc-card pad">
        <p className="ai-note">Record a class on your phone’s recorder app, then upload it here. You get the full text and the key points, and can turn it into a quiz. The recording itself isn’t kept.</p>
        {!isPremium(me) && <p className="ai-note"><PremiumBadge small /> Lecture notes are part of Premium.</p>}
        <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Title, e.g. Physics · Lecture 7" />
        <button className="btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Transcribing… this can take a minute' : '⬆️ Upload a recording'}</button>
        <input ref={fileRef} type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm" hidden onChange={upload} />
        {error && <div className="auth-error">{error}</div>}
      </div>
      {notes?.length > 0 && (
        <div className="acc-card pad">
          {notes.map((n) => (
            <button key={n._id} className="ln-row" onClick={() => view(n)}>
              <span>📝</span><div><strong>{n.title}</strong><small>{whenText(n.createdAt)} · {n.summary?.[0] || ''}</small></div>
            </button>
          ))}
        </div>
      )}
    </SubPanel>
  );
}

// ================= Study rooms (start one) =================
export function RoomsPanel({ me, conversations = [], onBack, onJoinRoom }) {
  const chats = useMemo(() => [...conversations].sort((a, b) => Number(!!b.user.isGroup) - Number(!!a.user.isGroup)).map((c) => c.user), [conversations]);
  const [pick, setPick] = useState(null);
  const [name, setName] = useState('');
  const [focus, setFocus] = useState(25);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try {
      const d = await api('/study/rooms', { method: 'POST', body: { ...(pick.isGroup ? { group: pick._id } : { to: pick._id }), name: name || `${pick.isGroup ? pick.name : 'Study'} room`, focus } });
      onJoinRoom(d.room.id);
    } catch (err) { if (!err.upgrade) setError(err.message); } finally { setBusy(false); }
  };
  return (
    <SubPanel title="🎥 Study rooms" onBack={onBack}>
      <p className="profile-note">Study together on video with a shared Pomodoro timer (up to 6 people). The invite goes into the chat you pick; anyone there can join for free. {isPremium(me) ? '' : 'Starting a room needs Premium.'}</p>
      <div className="acc-card pad">
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Room name, e.g. Maths grind" />
        <div className="chip-row">{[25, 50].map((m) => <button key={m} className={focus === m ? 'on' : ''} onClick={() => setFocus(m)}>{m} min focus</button>)}</div>
        <p className="tool-label">Invite</p>
        <div className="split-list">
          {chats.length === 0 && <p className="empty-note">Start a chat or a group first.</p>}
          {chats.map((u) => (
            <button key={u._id} type="button" className={`split-row ${pick?._id === u._id ? 'on' : ''}`} onClick={() => setPick(u)}>
              <Avatar user={u} size={30} /><span>{u.name}</span><i>{pick?._id === u._id ? '✓' : ''}</i>
            </button>
          ))}
        </div>
        {error && <div className="auth-error">{error}</div>}
        <button className="btn-primary" disabled={!pick || busy} onClick={go}>{busy ? 'Starting…' : 'Start study room'}</button>
      </div>
    </SubPanel>
  );
}
