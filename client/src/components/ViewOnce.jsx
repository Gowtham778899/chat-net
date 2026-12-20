// Photo sending options: normal/view-once chips, the 'send photo' dialog, the view-once card in the chat
// and its one-time full-screen viewer.
// Styles: styles/chat-attachments.css
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Modal from './Modal';
import { API_BASE, chatLockHeaders, getToken } from '../api';

export const MODES = [['', '🖼️', 'Normal'], ['once', '🕶️', 'View once'], ['10', '⏱️', '10 sec'], ['5', '⏱️', '5 sec']];

// Chips to choose how a photo is sent
export function ModeChips({ mode, onChange }) {
  return (
    <div className="chip-row mode-chips">
      {MODES.map(([v, ic, label]) => <button key={v} type="button" className={mode === v ? 'on' : ''} onClick={() => onChange(v)}>{ic} {label}</button>)}
    </div>
  );
}

// Preview of a chosen photo + caption + how it is sent
export function PhotoSendDialog({ file, caption: initial = '', onClose, onSend }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [mode, setMode] = useState('');
  const [caption, setCaption] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try { await onSend(file, mode ? '' : caption.trim(), mode); onClose(); }
    catch (e) { setError(e.message || 'Couldn’t send the photo'); setBusy(false); }
  };
  return (
    <Modal title="Send photo" onClose={onClose} className="photo-send">
      <img className="photo-send-img" src={url} alt="Your photo" />
      <ModeChips mode={mode} onChange={setMode} />
      {mode ? (
        <p className="ai-note">{mode === 'once' ? 'They can open it one time, then it is gone.' : `They can look at it for ${mode} seconds, once.`} It can’t be forwarded or saved from the chat.</p>
      ) : (
        <input className="photo-caption" value={caption} maxLength={700} onChange={(e) => setCaption(e.target.value)} placeholder="Add a caption…" onKeyDown={(e) => e.key === 'Enter' && !busy && go()} />
      )}
      {error && <div className="auth-error">{error}</div>}
      <button className="btn-primary" disabled={busy} onClick={go}>{busy ? 'Sending…' : 'Send'}</button>
    </Modal>
  );
}

// What the chat shows for a view-once / timed photo
export function ViewOnceBody({ m, me, mine, isGroup, onOpen }) {
  const v = m.viewOnce;
  const opened = (v.openedBy || []).includes(me._id);
  const label = v.seconds ? `${v.seconds} sec` : 'once';
  if (mine) {
    const n = (v.openedBy || []).length;
    return (
      <div className="vo-body mine">
        <span className="vo-ic">🕶️</span>
        <div><strong>Photo · {label}</strong><small>{n ? (isGroup ? `Opened by ${n}` : 'Opened') : 'Not opened yet'}</small></div>
      </div>
    );
  }
  if (opened || v.expired) {
    return <div className="vo-body done"><span className="vo-ic">🕶️</span><div><strong>Photo</strong><small>Opened</small></div></div>;
  }
  return (
    <button type="button" className="vo-body open" onClick={(e) => { e.stopPropagation(); onOpen(m); }}>
      <span className="vo-ic">🕶️</span>
      <div><strong>Tap to view</strong><small>Photo · {label}</small></div>
    </button>
  );
}

// Full-screen viewer. The picture is fetched now (the server hands it out once) and never stored.
export function ViewOnceViewer({ m, onClose }) {
  const [state, setState] = useState({ loading: true });
  const [left, setLeft] = useState(null);
  const [away, setAway] = useState(false);

  useEffect(() => {
    let alive = true; let url = null;
    fetch(`${API_BASE}/api/messages/${m._id}/open`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}`, ...chatLockHeaders() } })
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Couldn’t open this photo.');
        const secs = Number(r.headers.get('x-view-seconds')) || 0;
        const blob = await r.blob();
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setState({ url, secs });
        if (secs) setLeft(secs);
      })
      .catch((e) => alive && setState({ error: e.message }));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [m._id]);

  // countdown for timed photos
  useEffect(() => {
    if (left == null) return undefined;
    if (left <= 0) { onClose(); return undefined; }
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left, onClose]);

  // Best effort: hide the picture whenever the window loses focus or PrintScreen is pressed.
  // (A website can't truly block screenshots; this only makes them harder.)
  useEffect(() => {
    const hide = () => setAway(true);
    const show = () => setAway(document.visibilityState === 'hidden');
    const key = (e) => { if (e.key === 'PrintScreen') { setAway(true); navigator.clipboard?.writeText('').catch(() => {}); } if (e.key === 'Escape') onClose(); };
    window.addEventListener('blur', hide); window.addEventListener('focus', show);
    document.addEventListener('visibilitychange', show); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('blur', hide); window.removeEventListener('focus', show); document.removeEventListener('visibilitychange', show); window.removeEventListener('keydown', key); };
  }, [onClose]);

  return createPortal(
    <div className="vo-viewer" onContextMenu={(e) => e.preventDefault()}>
      <div className="vo-top">
        <button className="icon-btn light" onClick={onClose} aria-label="Close">✕</button>
        <span>{state.secs ? `⏱️ ${left}s` : '🕶️ View once'}</span>
        <span style={{ width: 40 }} />
      </div>
      <div className="vo-stage">
        {state.loading && <p className="vo-msg">Opening…</p>}
        {state.error && <p className="vo-msg">{state.error}</p>}
        {state.url && !away && <img src={state.url} alt="" draggable={false} />}
        {state.url && away && <p className="vo-msg">Hidden while the window isn’t in focus</p>}
      </div>
      {state.url && <p className="vo-foot">This photo disappears when you close it.</p>}
    </div>,
    document.body
  );
}
