// Chat settings dialogs: mute, disappearing messages, wallpaper, the chat-list row menu,
// and the incoming group-call card. Server: routes/chats.js, routes/meet.js (group-call).
// Styles: styles/extras.css
import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import Avatar from './Avatar';
import { api } from '../api';
import { chime, shrinkImage } from '../utils';
import { WALLPAPERS, wallpaperStyle } from '../wallpapers';

export const isMuted = (prefs) => !!prefs?.mutedUntil && new Date(prefs.mutedUntil) > new Date();
export const muteText = (prefs) => {
  if (!isMuted(prefs)) return '';
  const until = new Date(prefs.mutedUntil);
  if (until.getFullYear() > 9000) return 'Muted';
  return `Muted until ${until.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
};
export const DISAPPEAR = [[0, 'Off'], [86400, '24 hours'], [604800, '7 days'], [7776000, '90 days']];
export const disappearLabel = (s) => (DISAPPEAR.find(([v]) => v === s) || [0, 'Off'])[1];

// ---------- Mute ----------
export function MuteDialog({ name, prefs, onPick, onClose }) {
  return (
    <Modal title={`Mute ${name}`} onClose={onClose} className="x-dialog">
      <p className="x-note">No sounds or pop-ups for new messages. You’ll still see them in the chat, and people who @mention you still get through.</p>
      <div className="x-options">
        {[['8h', '8 hours'], ['1w', '1 week'], ['always', 'Always']].map(([v, l]) => (
          <button key={v} className="x-option" onClick={() => onPick(v)}>🔕 {l}</button>
        ))}
        {isMuted(prefs) && <button className="x-option" onClick={() => onPick('off')}>🔔 Unmute</button>}
      </div>
    </Modal>
  );
}

// ---------- Disappearing messages ----------
export function DisappearDialog({ seconds = 0, isGroup, canChange, onPick, onClose }) {
  const [pick, setPick] = useState(seconds);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Disappearing messages" onClose={onClose} className="x-dialog">
      <div className="x-hero">⏱️</div>
      <p className="x-note">New messages in this chat disappear for {isGroup ? 'everyone' : 'both of you'} after the time you pick, including photos, voice notes and files. Older messages stay. Anyone can still take a screenshot or forward a message before it goes.</p>
      {!canChange && <p className="x-warn">Only group admins can change this.</p>}
      <div className="x-options">
        {DISAPPEAR.map(([v, l]) => (
          <label key={v} className={`x-radio ${pick === v ? 'on' : ''}`}>
            <input type="radio" name="disappear" checked={pick === v} disabled={!canChange} onChange={() => setPick(v)} /> {l}
          </label>
        ))}
      </div>
      {canChange && (
        <button className="btn-primary" disabled={busy || pick === seconds} onClick={async () => { setBusy(true); try { await onPick(pick); onClose(); } catch (e) { alert(e.message); } finally { setBusy(false); } }}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      )}
    </Modal>
  );
}

// ---------- Wallpaper ----------
export function WallpaperDialog({ chatName, current, defaultWallpaper, onSave, onClose }) {
  const [pick, setPick] = useState(current || defaultWallpaper || 'none');
  const [scope, setScope] = useState(current ? 'chat' : defaultWallpaper ? 'all' : 'chat');
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState(String(current || defaultWallpaper || '').startsWith('photo:') ? (current || defaultWallpaper) : null);
  const fileRef = useRef(null);
  const upload = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const small = await shrinkImage(f, 1600, 0.82);
      const form = new FormData(); form.append('image', small, 'wallpaper.jpg');
      const d = await api('/chats/wallpaper', { method: 'POST', form });
      setUploaded(d.wallpaper); setPick(d.wallpaper);
    } catch (err) { alert(err.message); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true);
    try { await onSave(pick, scope); onClose(); } catch (err) { alert(err.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Chat wallpaper" onClose={onClose} className="x-dialog x-wall">
      <div className="x-wall-preview" style={wallpaperStyle(pick)}>
        <div className="x-bub in">Hey! How do you like the new wallpaper? 😍</div>
        <div className="x-bub out">Looks great 👌</div>
      </div>
      <div className="x-swatches">
        {WALLPAPERS.map((w) => (
          <button key={w.id} className={`x-swatch ${pick === w.id ? 'on' : ''}`} style={w.id === 'none' ? undefined : wallpaperStyle(w.id)} onClick={() => setPick(w.id)} title={w.name} aria-label={w.name}>
            {w.id === 'none' && <span>Aa</span>}
          </button>
        ))}
        {uploaded && <button className={`x-swatch ${pick === uploaded ? 'on' : ''}`} style={wallpaperStyle(uploaded)} onClick={() => setPick(uploaded)} title="Your photo" aria-label="Your photo" />}
        <button className="x-swatch add" onClick={() => fileRef.current?.click()} disabled={busy} title="Use my own photo" aria-label="Use my own photo">＋📷</button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={upload} />
      </div>
      <div className="chip-row x-scope">
        <button type="button" className={scope === 'chat' ? 'on' : ''} onClick={() => setScope('chat')}>Only {chatName}</button>
        <button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All chats</button>
      </div>
      <p className="x-note small">Only you see your wallpaper.</p>
      <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Set wallpaper'}</button>
    </Modal>
  );
}

// ---------- Chat list: long-press / right-click a chat ----------
export function RowMenu({ conv, at, onAction, onClose }) {
  const p = conv.prefs || {};
  const style = { left: Math.min(at.x, window.innerWidth - 220), top: Math.min(at.y, window.innerHeight - 200) };
  return (
    <>
      <div className="chat-menu-back" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className="chat-menu row-menu" role="menu" style={style}>
        {!p.archived && <button role="menuitem" onClick={() => onAction('pin')}>📌 {p.pinnedAt ? 'Unpin chat' : 'Pin chat'}</button>}
        <button role="menuitem" onClick={() => onAction('mute')}>{isMuted(p) ? '🔔 Unmute' : '🔕 Mute notifications'}</button>
        <button role="menuitem" onClick={() => onAction('archive')}>🗂️ {p.archived ? 'Unarchive chat' : 'Archive chat'}</button>
        {conv.unread > 0 && <button role="menuitem" onClick={() => onAction('read')}>✓ Mark as read</button>}
      </div>
    </>
  );
}

// ---------- Incoming group call ----------
export function GroupCallRing({ ring, muted, onJoin, onDecline }) {
  useEffect(() => {
    if (muted) return undefined;
    chime();
    const t = setInterval(chime, 2600);
    return () => clearInterval(t);
  }, [muted]);
  useEffect(() => { const t = setTimeout(onDecline, 45000); return () => clearTimeout(t); }, [onDecline]);
  return (
    <div className="gc-ring" role="alertdialog" aria-label="Incoming group call">
      <Avatar user={ring.group} size={48} />
      <div className="gc-ring-text">
        <b>{ring.group.name}</b>
        <small>{ring.kind === 'voice' ? '📞' : '📹'} {ring.from.name?.split(' ')[0]} started a group {ring.kind} call{muted ? ' · group muted' : ''}</small>
      </div>
      <button className="gc-btn no" onClick={onDecline} aria-label="Decline">✕</button>
      <button className="gc-btn yes" onClick={onJoin}>Join</button>
    </div>
  );
}
