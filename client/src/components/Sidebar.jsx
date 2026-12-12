import { useEffect, useState } from 'react';
import Avatar from './Avatar';
import Background3D from './Background3D';
import { api } from '../api';
import { listTime, previewText } from '../utils';
import { BackIcon, SearchIcon, Ticks } from './Icons';
import Dock from './Dock';
import CallsPanel from './CallsPanel';
import ProfilePanel from './ProfilePanel';
import SupportPanel from './SupportPanel';

function NewChatPanel({ onClose, onPick, online }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(q)}`)
        .then((d) => alive && setUsers(d.users))
        .catch(() => alive && setUsers([]))
        .finally(() => alive && setLoading(false));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>New chat</h2>
      </div>
      <div className="search-bar">
        <SearchIcon />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or username" />
      </div>
      <div className="list">
        {!loading && users.length === 0 && (
          <p className="empty-note">{q ? 'No one found with that name.' : 'No other users yet. Ask a friend to create an account!'}</p>
        )}
        {users.map((u) => (
          <button key={u._id} className="row" onClick={() => onPick(u)}>
            <Avatar user={u} online={online[u._id] ?? u.online} />
            <div className="row-body">
              <div className="row-top"><span className="row-name">{u.name}</span></div>
              <div className="row-bottom"><span className="row-preview">@{u.username} · {u.about}</span></div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Sidebar({ me, conversations, activeId, onSelect, online, typing, onLogout, hidden, onCall, callBusy, onUserUpdate, supportKey, getSocketId }) {
  const [filter, setFilter] = useState('');
  const [view, setView] = useState('chats'); // chats | new | calls | profile
  const showNew = view === 'new';
  const setShowNew = (on) => setView(on ? 'new' : 'chats');
  const back = () => setView('chats');
  // Red dot on Help when support replied and you haven't looked yet
  const [seenSupport, setSeenSupport] = useState(0);
  useEffect(() => { if (view === 'support') setSeenSupport(supportKey); }, [view, supportKey]);

  const shown = conversations.filter((c) => {
    const f = filter.trim().toLowerCase();
    return !f || c.user.name.toLowerCase().includes(f) || c.user.username.includes(f);
  });

  return (
    <aside className={`sidebar ${hidden ? 'mobile-hidden' : ''}`}>
      <div className="sidebar-3d"><Background3D bubbles={0} dots={30} opacity={0.7} /></div>
      {view === 'calls' ? (
        <CallsPanel
          me={me}
          online={online}
          onClose={back}
          onOpenChat={onSelect}
          onCall={onCall}
          callBusy={callBusy}
          refreshKey={callBusy}
        />
      ) : view === 'support' ? (
        <SupportPanel onClose={back} refreshKey={supportKey} />
      ) : view === 'profile' ? (
        <ProfilePanel me={me} onClose={back} onUserUpdate={onUserUpdate} onLogout={onLogout} onSupport={() => setView('support')} getSocketId={getSocketId} />
      ) : showNew ? (
        <NewChatPanel
          online={online}
          onClose={() => setShowNew(false)}
          onPick={(u) => {
            setShowNew(false);
            onSelect(u);
          }}
        />
      ) : (
        <>
          <header className="sidebar-header">
            <div className="brand">
              <span className="brand-logo" aria-hidden="true">
                <img src="/logo.svg" alt="" />
              </span>
              <h1 className="brand-name">Chat Net</h1>
            </div>
            <button className="me-btn" title={`${me.name} · Profile`} aria-label="Profile" onClick={() => setView('profile')}>
              <Avatar user={me} size={36} />
            </button>
          </header>

          <div className="search-bar">
            <SearchIcon />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search chats" />
          </div>

          <div className="list">
            {conversations.length === 0 && (
              <div className="empty-note">
                <p>No chats yet.</p>
                <button className="btn-primary small" onClick={() => setShowNew(true)}>Start a new chat</button>
              </div>
            )}
            {shown.map(({ user, lastMessage, unread }) => {
              const mine = lastMessage?.from === me._id;
              const isTyping = typing[user._id];
              return (
                <button key={user._id} className={`row ${activeId === user._id ? 'active' : ''}`} onClick={() => onSelect(user)}>
                  <Avatar user={user} online={online[user._id]} />
                  <div className="row-body">
                    <div className="row-top">
                      <span className="row-name">{user.name}</span>
                      {lastMessage && <span className={`row-time ${unread ? 'unread' : ''}`}>{listTime(lastMessage.createdAt)}</span>}
                    </div>
                    <div className="row-bottom">
                      {isTyping ? (
                        <span className="row-preview typing">typing…</span>
                      ) : (
                        <span className="row-preview">
                          {mine && lastMessage.type !== 'call' && <Ticks status={lastMessage.status} />}
                          {previewText(lastMessage, me._id)}
                        </span>
                      )}
                      {unread > 0 && <span className="badge">{unread}</span>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
      <Dock view={view} onChange={setView} helpDot={supportKey > seenSupport && view !== 'support'} />
    </aside>
  );
}
