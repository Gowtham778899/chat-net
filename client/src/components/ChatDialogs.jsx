// Message menu (react, reply, copy, star, delete…), 'who reacted' sheet and the forward dialog.
// Styles: styles/chat.css and styles/chat-attachments.css
import { useLayoutEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import { CloseIcon, CopyIcon, EditIcon, ForwardIcon, ReplyIcon, SearchIcon, StarIcon, TrashIcon } from './Icons';

export const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const MORE = ['🔥', '🎉', '😍', '👏', '😡', '🤔', '💯', '🥳', '😎', '🤣', '😭', '🙌', '✅', '👀', '💔', '🤝', '😅', '🥺'];
const EDIT_MS = 15 * 60 * 1000;
const DELETE_MS = 48 * 60 * 60 * 1000;

// Popup next to a message: quick reactions + actions
export function MessageMenu({ m, anchor, me, onClose, onReact, onReply, onCopy, onForward, onStar, onEdit, onDelete, onSmart, onTranslate, onTranscript }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ top: -9999, left: 0 });
  const [more, setMore] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const mine = m.from === me._id;
  const age = Date.now() - new Date(m.createdAt).getTime();
  const canEdit = mine && m.type === 'text' && !m.forwarded && age < EDIT_MS;
  const canDeleteAll = mine && age < DELETE_MS;
  const myReaction = m.reactions?.find((r) => r.user === me._id)?.emoji;
  const canForward = !m.viewOnce && !['call', 'poll', 'todo', 'expense', 'location', 'studyset', 'room'].includes(m.type);
  const isText = m.type === 'text' && !!m.text && !m.deleted && !m.auto;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let top = r.bottom + 8;
    if (top + h > vh - 12) top = r.top - h - 8;
    if (top < 12) top = Math.max(12, (vh - h) / 2);
    let left = mine ? r.right - w : r.left;
    left = Math.min(Math.max(10, left), vw - w - 10);
    setPos({ top, left });
  }, [anchor, mine, more, confirmDel]);

  return (
    <div className="msg-menu-back" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div ref={ref} className="msg-menu" style={pos} onClick={(e) => e.stopPropagation()} role="menu">
        {confirmDel ? (
          <div className="del-confirm">
            <p>Delete message?</p>
            {canDeleteAll && <button className="danger" onClick={() => onDelete(true)}>Delete for everyone</button>}
            <button className="danger" onClick={() => onDelete(false)}>Delete for me</button>
            <button onClick={() => setConfirmDel(false)}>Cancel</button>
          </div>
        ) : (
          <>
            {!m.deleted && (
              <div className="react-bar">
                {QUICK.map((e) => (
                  <button key={e} className={myReaction === e ? 'on' : ''} onClick={() => onReact(e)} aria-label={`React ${e}`}>{e}</button>
                ))}
                <button className="react-more" onClick={() => setMore((v) => !v)} aria-label="More reactions">{more ? '−' : '+'}</button>
              </div>
            )}
            {more && (
              <div className="react-grid">
                {MORE.map((e) => <button key={e} className={myReaction === e ? 'on' : ''} onClick={() => onReact(e)}>{e}</button>)}
              </div>
            )}
            <div className="menu-list">
              {!m.deleted && <button role="menuitem" onClick={onReply}><ReplyIcon /> Reply</button>}
              {!m.deleted && m.text && !m.viewOnce && !['poll', 'todo', 'expense', 'studyset', 'room'].includes(m.type) && <button role="menuitem" onClick={onCopy}><CopyIcon size={18} /> Copy</button>}
              {isText && !mine && <button role="menuitem" onClick={onSmart}>✨ Reply ideas</button>}
              {isText && <button role="menuitem" onClick={onTranslate}>🌐 Translate</button>}
              {m.type === 'audio' && !m.deleted && !m.transcript?.text && <button role="menuitem" onClick={onTranscript}>📝 Transcript ✨</button>}
              {!m.deleted && canForward && <button role="menuitem" onClick={onForward}><ForwardIcon /> Forward</button>}
              {!m.deleted && <button role="menuitem" onClick={onStar}><StarIcon filled={m.starred} /> {m.starred ? 'Unstar' : 'Star'}</button>}
              {canEdit && !m.deleted && <button role="menuitem" onClick={onEdit}><EditIcon /> Edit</button>}
              <button role="menuitem" className="danger" onClick={() => setConfirmDel(true)}><TrashIcon size={18} /> Delete</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Who reacted with what. Tap your own to remove it.
export function ReactionsSheet({ m, me, people, onRemove, onClose }) {
  const nameOf = (id) => (id === me._id ? 'You' : people.get(id)?.name || 'Someone');
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal-card react-sheet" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-x" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        <h2 className="modal-title">Reactions</h2>
        {(m.reactions || []).map((r) => (
          <div key={r.user} className="react-row">
            <Avatar user={r.user === me._id ? me : people.get(r.user) || { _id: r.user, name: '?' }} size={36} />
            <span className="react-name">{nameOf(r.user)}{r.user === me._id && <small>Tap to remove</small>}</span>
            <button className="react-emoji" disabled={r.user !== me._id} onClick={() => { onRemove(r.emoji); onClose(); }}>{r.emoji}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// Pick chats to forward a message to
export function ForwardDialog({ m, conversations, onClose, onSend }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState([]);
  const [busy, setBusy] = useState(false);
  const list = conversations.filter((c) => !q || c.user.name.toLowerCase().includes(q.toLowerCase()));
  const toggle = (c) => setSel((s) => (s.some((x) => x._id === c._id) ? s.filter((x) => x._id !== c._id) : s.length >= 5 ? s : [...s, c]));
  const go = async () => { setBusy(true); await onSend(sel); setBusy(false); onClose(); };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal-card fwd-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-x" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        <h2 className="modal-title">Forward to…</h2>
        <p className="otp-sub fwd-preview">“{m.text || { image: '📷 Photo', gif: '🎞️ GIF', sticker: '✨ Sticker', audio: '🎤 Voice message' }[m.type] || 'Message'}”</p>
        <div className="search-bar in-modal"><SearchIcon /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" /></div>
        <div className="fwd-list">
          {list.length === 0 && <p className="empty-note">No chats found.</p>}
          {list.map(({ user: c }) => {
            const on = sel.some((x) => x._id === c._id);
            return (
              <button key={c._id} className={`fwd-row ${on ? 'on' : ''}`} onClick={() => toggle(c)}>
                <Avatar user={c} size={38} />
                <span className="fwd-name">{c.name}{c.isGroup && <small>Group · {c.members?.length} people</small>}</span>
                <span className="fwd-check" aria-hidden="true">{on ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
        <p className="fwd-hint">You can forward to up to 5 chats at once.</p>
        <button className="btn-primary" disabled={!sel.length || busy} onClick={go}>
          {busy ? 'Sending…' : sel.length ? `Send to ${sel.length} chat${sel.length > 1 ? 's' : ''}` : 'Pick a chat'}
        </button>
      </div>
    </div>
  );
}
