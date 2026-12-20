// Starred messages from all chats; tap one to jump to it. Styles: styles/panels.css
import { useEffect, useState } from 'react';
import Avatar from './Avatar';
import { api } from '../api';
import { listTime, previewText } from '../utils';
import { BackIcon, StarIcon } from './Icons';

// Every message I starred, across all chats. Tap one to jump to it.
export default function StarredPanel({ me, onClose, onOpen }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/messages/starred').then((d) => setList(d.starred)).catch((e) => setError(e.message)); }, []);
  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Starred messages</h2>
      </div>
      <div className="list starred-list">
        {error && <div className="auth-error acc-pad">{error}</div>}
        {!list && !error && <p className="empty-note">Loading…</p>}
        {list?.length === 0 && (
          <div className="empty-note"><StarIcon size={36} /><p>No starred messages.<br />Long-press (or right-click) a message and tap <b>Star</b> to save it here.</p></div>
        )}
        {list?.map(({ message: m, chat, sender }) => (
          <button key={m._id} className="starred-row" onClick={() => onOpen(chat, m._id)}>
            <div className="starred-head">
              <Avatar user={sender || chat} size={26} />
              <span>{m.from === me._id ? 'You' : sender?.name} <small>▸ {chat.isGroup ? chat.name : m.from === me._id ? chat.name : 'You'}</small></span>
              <small className="starred-time">{listTime(m.createdAt)}</small>
            </div>
            <div className="starred-body">{previewText(m, me._id)}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
