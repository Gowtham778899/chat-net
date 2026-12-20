// Status tab: post text/photo statuses, watch others' statuses (full-screen viewer), see who viewed yours.
// Styles: styles/panels.css
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Avatar from './Avatar';
import Camera from './Camera';
import { api, fileUrl } from '../api';
import { listTime, timeOf } from '../utils';
import { BackIcon, CloseIcon, EditIcon, SendIcon, TrashIcon } from './Icons';

const BGS = ['#48426d', '#312c51', '#f1aa9b', '#f0c38e', '#2a9d8f', '#e76f51', '#6d597a', '#264653', '#b5179e', '#3a86ff'];
const DARK_TEXT = new Set(['#f1aa9b', '#f0c38e']);
const SHOW_MS = 5000;
const ago = (d) => {
  const mins = Math.round((Date.now() - new Date(d)) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  return `${new Date(d).toDateString() === new Date().toDateString() ? 'Today' : 'Yesterday'}, ${timeOf(d)}`;
};

// Ring around the avatar: one segment per status, faded once seen
function Ring({ count, seenCount = 0, size = 58, children }) {
  const r = size / 2 - 2;
  const c = 2 * Math.PI * r;
  const gap = count > 1 ? 4 : 0;
  const seg = c / count - gap;
  return (
    <span className="status-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="2.6" strokeLinecap="round"
            stroke={i < seenCount ? 'rgba(255,255,255,.28)' : 'url(#ringGrad)'}
            strokeDasharray={`${Math.max(seg, 1)} ${c}`} strokeDashoffset={-i * (seg + gap)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ))}
        <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3cd9f" /><stop offset="1" stopColor="#f1aa9b" /></linearGradient></defs>
      </svg>
      <span className="status-ring-in">{children}</span>
    </span>
  );
}

// Write a text status on a coloured background
function TextComposer({ onClose, onPosted }) {
  const [text, setText] = useState('');
  const [bg, setBg] = useState(BGS[0]);
  const [busy, setBusy] = useState(false);
  const post = async () => {
    setBusy(true);
    try { await api('/status', { method: 'POST', body: { text, bg } }); onPosted(); }
    catch (e) { alert(e.message); setBusy(false); }
  };
  return (
    <div className="story-full" style={{ background: bg, color: DARK_TEXT.has(bg) ? '#231f3b' : '#fff' }}>
      <div className="story-top">
        <button className="icon-btn light" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        <div className="story-colors">
          {BGS.map((c) => <button key={c} className={c === bg ? 'on' : ''} style={{ background: c }} onClick={() => setBg(c)} aria-label={`Colour ${c}`} />)}
        </div>
      </div>
      <textarea className="story-input" autoFocus maxLength={700} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a status" />
      <button className="story-send" disabled={!text.trim() || busy} onClick={post} aria-label="Post status"><SendIcon /></button>
    </div>
  );
}

// Preview a photo, add a caption, post
function PhotoComposer({ file, onClose, onPosted }) {
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [url] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const post = async () => {
    setBusy(true);
    const form = new FormData();
    form.append('photo', file);
    if (caption.trim()) form.append('text', caption.trim());
    try { await api('/status', { method: 'POST', form }); onPosted(); }
    catch (e) { alert(e.message); setBusy(false); }
  };
  return (
    <div className="story-full dark">
      <div className="story-top"><button className="icon-btn light" onClick={onClose} aria-label="Close"><CloseIcon /></button></div>
      <img className="story-img" src={url} alt="" />
      <div className="story-caption-row">
        <input value={caption} maxLength={700} onChange={(e) => setCaption(e.target.value)} placeholder="Add a caption…" />
        <button className="story-send inline" disabled={busy} onClick={post} aria-label="Post status"><SendIcon /></button>
      </div>
    </div>
  );
}

// Full-screen viewer with progress bars. Tap left/right, hold to pause.
function Viewer({ owner, statuses, startAt = 0, mine, onClose, onSeen, onDelete, onNextPerson, onPrevPerson }) {
  const [i, setI] = useState(startAt);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [viewers, setViewers] = useState(null);
  const s = statuses[i];
  const startRef = useRef(Date.now());
  const elapsed = useRef(0);

  const next = useCallback(() => {
    if (i < statuses.length - 1) setI(i + 1);
    else if (onNextPerson) onNextPerson();
    else onClose();
  }, [i, statuses.length, onNextPerson, onClose]);
  const prev = () => (i > 0 ? setI(i - 1) : onPrevPerson ? onPrevPerson() : setProgress(0));

  useEffect(() => {
    if (!s) return;
    elapsed.current = 0;
    startRef.current = Date.now();
    setProgress(0);
    setViewers(null);
    if (!mine && !s.seen) onSeen(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?._id]);
  useEffect(() => {
    if (paused || viewers) { elapsed.current += Date.now() - startRef.current; return; }
    startRef.current = Date.now();
    const t = setInterval(() => {
      const p = (elapsed.current + Date.now() - startRef.current) / SHOW_MS;
      if (p >= 1) { clearInterval(t); next(); } else setProgress(p);
    }, 50);
    return () => clearInterval(t);
  }, [paused, viewers, s?._id, next]);

  if (!s) return null;
  const showViewers = async () => {
    try { setViewers((await api(`/status/${s._id}/viewers`)).viewers); } catch (e) { alert(e.message); }
  };
  const hold = { onPointerDown: () => setPaused(true), onPointerUp: () => setPaused(false), onPointerLeave: () => setPaused(false) };

  return (
    <div className={`story-full viewer-mode ${s.type === 'image' ? 'dark' : ''}`} style={s.type === 'text' ? { background: s.bg, color: DARK_TEXT.has(s.bg) ? '#231f3b' : '#fff' } : undefined}>
      <div className="story-bars">
        {statuses.map((x, k) => <span key={x._id}><i style={{ width: `${k < i ? 100 : k === i ? progress * 100 : 0}%` }} /></span>)}
      </div>
      <div className="story-top">
        <button className="icon-btn light" onClick={onClose} aria-label="Close"><BackIcon /></button>
        <Avatar user={owner} size={38} />
        <div className="story-who"><strong>{mine ? 'My status' : owner.name}</strong><small>{ago(s.createdAt)}</small></div>
        {mine && <button className="icon-btn light" onClick={() => { if (confirm('Delete this status?')) onDelete(s); }} aria-label="Delete status"><TrashIcon size={20} /></button>}
      </div>
      <div className="story-stage" {...hold}>
        {s.type === 'image' ? <img className="story-img" src={fileUrl(s.imageUrl)} alt="" draggable="false" /> : <p className={`story-text ${s.text.length > 120 ? 'long' : ''}`}>{s.text}</p>}
        <button className="story-tap left" onClick={prev} aria-label="Previous" />
        <button className="story-tap right" onClick={next} aria-label="Next" />
      </div>
      {s.type === 'image' && s.text && <div className="story-caption">{s.text}</div>}
      {mine && (
        <button className="story-views" onClick={showViewers}>👁 {s.views || 0} view{s.views === 1 ? '' : 's'}</button>
      )}
      {viewers && (
        <div className="story-sheet" onClick={(e) => e.stopPropagation()}>
          <div className="story-sheet-head"><strong>Viewed by {viewers.length}</strong><button className="icon-btn" onClick={() => setViewers(null)} aria-label="Close"><CloseIcon size={18} /></button></div>
          {viewers.length === 0 && <p className="empty-note">No views yet.</p>}
          {viewers.map((v) => (
            <div key={v.user._id} className="acc-row slim"><Avatar user={v.user} size={36} /><div className="acc-row-body"><strong>{v.user.name}</strong><small>{listTime(v.at)}</small></div></div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StatusPanel({ me, onClose, refreshKey, onSeenAll }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [compose, setCompose] = useState(null); // 'text' | File
  const [open, setOpen] = useState(null); // { who: 'mine' } | { idx }
  const [camera, setCamera] = useState(false);
  const fileRef = useRef(null);
  const load = useCallback(() => api('/status').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { if (data) onSeenAll?.(data.updates.every((u) => u.allSeen)); }, [data, onSeenAll]);

  const markSeen = (s) => {
    api(`/status/${s._id}/view`, { method: 'POST' }).catch(() => {});
    setData((d) => d && {
      ...d,
      updates: d.updates.map((u) => {
        const statuses = u.statuses.map((x) => (x._id === s._id ? { ...x, seen: true } : x));
        return { ...u, statuses, allSeen: statuses.every((x) => x.seen) };
      }),
    });
  };
  const posted = () => { setCompose(null); load(); };

  const recent = data?.updates.filter((u) => !u.allSeen) || [];
  const seen = data?.updates.filter((u) => u.allSeen) || [];
  const ordered = [...recent, ...seen];

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Status<small className="panel-sub">Disappears after 24 hours</small></h2>
      </div>
      <div className="list status-list">
        {error && <div className="auth-error acc-pad">{error}</div>}
        <div className="row my-status">
          <button className="my-status-main" onClick={() => (data?.mine.length ? setOpen({ who: 'mine' }) : setCamera(true))}>
            {data?.mine.length ? (
              <Ring count={data.mine.length} seenCount={data.mine.length}><Avatar user={me} size={46} /></Ring>
            ) : (
              <span className="my-status-av"><Avatar user={me} size={50} /><span className="plus">+</span></span>
            )}
            <div className="row-body">
              <div className="row-top"><span className="row-name">My status</span></div>
              <div className="row-bottom"><span className="row-preview">{data?.mine.length ? `${data.mine.length} update${data.mine.length > 1 ? 's' : ''} · ${ago(data.mine[data.mine.length - 1].createdAt)}` : 'Tap to add a status update'}</span></div>
            </div>
          </button>
          <div className="status-add">
            <button className="icon-btn" onClick={() => setCompose('text')} aria-label="Text status" title="Text status"><EditIcon size={18} /></button>
            <button className="icon-btn" onClick={() => setCamera(true)} aria-label="Camera status" title="Camera">📷</button>
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { if (f.size > 5 * 1024 * 1024) alert('Please pick a photo under 5 MB.'); else setCompose(f); } }} />
        </div>

        {!data && !error && <p className="empty-note">Loading…</p>}
        {data && data.updates.length === 0 && (
          <p className="empty-note">No status updates from your contacts yet.<br />When people you chat with post, they'll show here.</p>
        )}
        {[['Recent updates', recent], ['Viewed updates', seen]].map(([title, list]) => list.length > 0 && (
          <div key={title}>
            <h3 className="status-h">{title}</h3>
            {list.map((u) => (
              <button key={u.user._id} className="row" onClick={() => setOpen({ idx: ordered.indexOf(u) })}>
                <Ring count={u.statuses.length} seenCount={u.statuses.filter((s) => s.seen).length}><Avatar user={u.user} size={46} /></Ring>
                <div className="row-body">
                  <div className="row-top"><span className="row-name">{u.user.name}</span></div>
                  <div className="row-bottom"><span className="row-preview">{ago(u.latest)}</span></div>
                </div>
              </button>
            ))}
          </div>
        ))}
      </div>

      {createPortal(<>
      {camera && (
        <Camera
          title="New status"
          sendLabel="Post status"
          onClose={() => setCamera(false)}
          onDone={async (file, caption) => {
            const form = new FormData();
            form.append('photo', file);
            if (caption) form.append('text', caption);
            await api('/status', { method: 'POST', form });
            setCamera(false);
            load();
          }}
        />
      )}
      {compose === 'text' && <TextComposer onClose={() => setCompose(null)} onPosted={posted} />}
      {compose instanceof File && <PhotoComposer file={compose} onClose={() => setCompose(null)} onPosted={posted} />}
      {open?.who === 'mine' && data?.mine.length > 0 && (
        <Viewer owner={me} statuses={data.mine} mine onClose={() => setOpen(null)} onSeen={() => {}}
          onDelete={async (s) => { try { await api(`/status/${s._id}`, { method: 'DELETE' }); setOpen(null); load(); } catch (e) { alert(e.message); } }} />
      )}
      {open?.idx !== undefined && ordered[open.idx] && (
        <Viewer
          key={ordered[open.idx].user._id}
          owner={ordered[open.idx].user}
          statuses={ordered[open.idx].statuses}
          startAt={Math.max(0, ordered[open.idx].statuses.findIndex((s) => !s.seen))}
          onClose={() => setOpen(null)}
          onSeen={markSeen}
          onNextPerson={open.idx < ordered.length - 1 ? () => setOpen({ idx: open.idx + 1 }) : null}
          onPrevPerson={open.idx > 0 ? () => setOpen({ idx: open.idx - 1 }) : null}
        />
      )}
      </>, document.body)}
    </div>
  );
}
