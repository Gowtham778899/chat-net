// Left side of the app: chat list with search, and the panels opened from the tab bar
// (new chat, status, calls, meet, profile, support, starred). Styles: styles/layout.css and styles/panels.css
import { useEffect, useRef, useState } from 'react';
import { MuteDialog, RowMenu, isMuted } from './ChatSettings';
import Avatar from './Avatar';
import { api } from '../api';
import { inFocus, listTime, moodLine, previewText, whenText } from '../utils';
import { BackIcon, SearchIcon, Ticks } from './Icons';
import Dock from './Dock';
import CallsPanel from './CallsPanel';
import ProfilePanel from './ProfilePanel';
import SupportPanel from './SupportPanel';
import StatusPanel from './StatusPanel';
import StarredPanel from './StarredPanel';
import ThemeToggle from './ThemeToggle';
import MeetPanel from './MeetPanel';
import { NewGroupPanel } from './GroupInfo';
import { GroupIcon } from './Icons';

function NewChatPanel({ onClose, onPick, online, onNewGroup }) {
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
        {!q && (
          <button className="row new-group-row" onClick={onNewGroup}>
            <span className="new-group-ic"><GroupIcon size={22} /></span>
            <div className="row-body"><div className="row-top"><span className="row-name">New group</span></div><div className="row-bottom"><span className="row-preview">Chat with several people at once</span></div></div>
          </button>
        )}
        {!loading && users.length === 0 && (
          <p className="empty-note">{q ? 'No one found with that name.' : 'No other users yet. Ask a friend to create an account!'}</p>
        )}
        {users.map((u) => (
          <button key={u._id} className="row" onClick={() => onPick(u)}>
            <Avatar user={u} online={online[u._id] ?? u.online} />
            <div className="row-body">
              <div className="row-top"><span className="row-name">{u.name}{u.isBot && <span className="bot-badge">BOT</span>}</span></div>
              <div className="row-bottom"><span className="row-preview">@{u.username} · {u.about}</span></div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// Long-press (phones) or right-click (computers) on a chat opens its menu
function useLongPress(onOpen) {
  const t = useRef(null);
  const fired = useRef(false);
  const clear = () => { clearTimeout(t.current); t.current = null; };
  return {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return;
      fired.current = false;
      const at = { x: e.clientX, y: e.clientY };
      t.current = setTimeout(() => { fired.current = true; onOpen(at); }, 500);
    },
    onPointerUp: clear, onPointerLeave: clear, onPointerCancel: clear, onPointerMove: (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) clear(); },
    onContextMenu: (e) => { e.preventDefault(); clear(); onOpen({ x: e.clientX, y: e.clientY }); },
    onClickCapture: (e) => { if (fired.current) { e.preventDefault(); e.stopPropagation(); fired.current = false; } },
  };
}

function ChatRow({ conv, children, onMenu, ...rest }) {
  const press = useLongPress((at) => onMenu(conv, at));
  return <button {...rest} {...press}>{children}</button>;
}

// "Turn on notifications" (only while the browser hasn't been asked yet)
function NotifBanner() {
  const [show, setShow] = useState(() => 'Notification' in window && Notification.permission === 'default' && !localStorage.getItem('chatnet_notif_dismissed'));
  if (!show) return null;
  const hide = () => { localStorage.setItem('chatnet_notif_dismissed', '1'); setShow(false); };
  return (
    <div className="notif-banner">
      🔔 Get a pop-up for new messages.
      <button onClick={() => Notification.requestPermission().finally(() => setShow(false))}>Turn on</button>
      <button className="x" onClick={hide} aria-label="Not now">✕</button>
    </div>
  );
}

export default function Sidebar({ me, conversations, activeId, onSelect, online, typing, onLogout, hidden, onCall, callBusy, onUserUpdate, supportKey, statusKey, getSocketId, onJoinMeet, onPref, onMarkRead }) {
  const [filter, setFilter] = useState('');
  const [archivedView, setArchivedView] = useState(false);
  const [rowMenu, setRowMenu] = useState(null); // { conv, at }
  const [muteFor, setMuteFor] = useState(null);  // conversation being muted
  // chats | new | status | calls | meet | profile … (the app icon's "New meeting" shortcut opens with ?open=meet)
  const [view, setView] = useState(() => (new URLSearchParams(location.search).get('open') === 'meet' ? 'meet' : 'chats'));
  const showNew = view === 'new';
  const setShowNew = (on) => setView(on ? 'new' : 'chats');
  const back = () => setView('chats');
  // Other parts of the app can open a page here: openSidebar('profile', 'privacy') in api.js
  const [navSub, setNavSub] = useState(null);
  useEffect(() => {
    const go = (e) => { setView(e.detail.view); setNavSub({ view: e.detail.view, sub: e.detail.sub, at: Date.now() }); };
    window.addEventListener('chatnet:nav', go);
    return () => window.removeEventListener('chatnet:nav', go);
  }, []);
  const subFor = (v) => (navSub?.view === v ? navSub.sub : undefined);
  // Red dot on Help when support replied and you haven't looked yet
  const [seenSupport, setSeenSupport] = useState(0);
  // Dot on Status when there are updates you haven't watched
  const [statusUnseen, setStatusUnseen] = useState(false);
  useEffect(() => {
    if (view === 'status') return;
    api('/status').then((d) => setStatusUnseen(d.updates.some((u) => !u.allSeen))).catch(() => {});
  }, [statusKey, view]);
  useEffect(() => { if (view === 'support') setSeenSupport(supportKey); }, [view, supportKey]);

  const f = filter.trim().toLowerCase();
  const matches = (c) => !f || c.user.name.toLowerCase().includes(f) || (c.user.username || '').includes(f);
  const archived = conversations.filter((c) => c.prefs?.archived);
  // Search looks through everything; otherwise archived chats live in their own folder
  const base = f ? conversations.filter(matches) : archivedView ? archived : conversations.filter((c) => !c.prefs?.archived);
  // Pinned chats first (newest pin on top), then by latest message
  const pinnedAt = (c) => (c.prefs?.pinnedAt && !c.prefs?.archived ? new Date(c.prefs.pinnedAt).getTime() : 0);
  const shown = [...base].sort((a, b) => pinnedAt(b) - pinnedAt(a));
  const archivedUnread = archived.filter((c) => c.unread > 0).length;
  useEffect(() => { if (archivedView && !archived.length) setArchivedView(false); }, [archivedView, archived.length]);

  const rowAction = (action) => {
    const c = rowMenu.conv;
    setRowMenu(null);
    if (action === 'pin') onPref(c.user._id, { pinned: !c.prefs?.pinnedAt });
    if (action === 'archive') onPref(c.user._id, { archived: !c.prefs?.archived });
    if (action === 'read') onMarkRead(c.user);
    if (action === 'mute') { if (isMuted(c.prefs)) onPref(c.user._id, { mute: 'off' }); else setMuteFor(c); }
  };

  return (
    <aside className={`sidebar ${hidden ? 'mobile-hidden' : ''}`}>
      {/* Everything except the tab bar. Computers: the tab bar is a column on the left;
          phones: it stays at the bottom (styles/layout.css) */}
      <div className="sidebar-main">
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
      ) : view === 'status' ? (
        <StatusPanel me={me} onClose={back} refreshKey={statusKey} onSeenAll={(all) => setStatusUnseen(!all)} />
      ) : view === 'starred' ? (
        <StarredPanel me={me} onClose={() => setView('profile')} onOpen={(chat, id) => onSelect(chat, id)} />
      ) : view === 'newgroup' ? (
        <NewGroupPanel online={online} onClose={() => setView('new')} onCreated={(g) => { setView('chats'); onSelect(g); }} />
      ) : view === 'meet' ? (
        <MeetPanel me={me} conversations={conversations} onClose={back} onJoin={onJoinMeet} />
      ) : view === 'support' ? (
        <SupportPanel onClose={() => setView('profile')} refreshKey={supportKey} />
      ) : view === 'profile' ? (
        <ProfilePanel key={`profile-${navSub?.at || 0}`} me={me} conversations={conversations} initialSub={subFor('profile')} onClose={back} onUserUpdate={onUserUpdate} onLogout={onLogout} onSupport={() => setView('support')} onStarred={() => setView('starred')} getSocketId={getSocketId} />
      ) : showNew ? (
        <NewChatPanel
          online={online}
          onNewGroup={() => setView('newgroup')}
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
                <img src="/logo.png" alt="" />
              </span>
              <h1 className="brand-name">Chat <span className="brand-net">Net</span></h1>
            </div>
            <div className="header-actions">
              <ThemeToggle />
              <button className="me-btn" title={`${me.name} · Profile`} aria-label="Profile" onClick={() => setView('profile')}>
                <Avatar user={me} size={36} />
              </button>
            </div>
          </header>

          {me.focus && <button className="focus-banner" onClick={() => setView('profile')}>🎯 Focus mode on until {whenText(me.focus.until)}<small>Tap to change</small></button>}
          <div className="search-bar">
            <SearchIcon />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search chats" />
          </div>

          <NotifBanner />
          <div className="list">
            {archivedView && !f && (
              <div className="archived-head">
                <button onClick={() => setArchivedView(false)} aria-label="Back to chats">← Chats</button>
                <span>Archived chats stay here when new messages arrive. Long-press or right-click to unarchive.</span>
              </div>
            )}
            {!archivedView && !f && archived.length > 0 && (
              <button className="archived-row" onClick={() => setArchivedView(true)}>
                <span className="arch-ic" aria-hidden="true">🗂️</span>
                Archived
                {archivedUnread > 0 ? <span className="badge muted">{archivedUnread}</span> : <small className="row-time">{archived.length}</small>}
              </button>
            )}
            {conversations.length === 0 && (
              <div className="empty-note">
                <p>No chats yet.</p>
                <button className="btn-primary small" onClick={() => setShowNew(true)}>Start a new chat</button>
              </div>
            )}
            {shown.map((conv) => {
              const { user, lastMessage, unread, prefs, mentions } = conv;
              const muted = isMuted(prefs);
              const pinned = !!prefs?.pinnedAt && !prefs?.archived;
              const mine = lastMessage?.from === me._id;
              const isTyping = typing[user._id];
              const typingWho = user.isGroup && isTyping ? user.members?.find((u) => u._id === isTyping)?.name.split(' ')[0] : null;
              const senderName = user.isGroup && lastMessage && !mine && lastMessage.type !== 'system' && !lastMessage.deleted
                ? user.members?.find((u) => u._id === lastMessage.from)?.name.split(' ')[0] : null;
              const lockedChat = (me.lockedChats || []).includes(user._id) || lastMessage?.masked;
              const mood = !user.isGroup && moodLine(user);
              return (
                <ChatRow key={user._id} conv={conv} onMenu={(c, at) => setRowMenu({ conv: c, at })} className={`row ${activeId === user._id ? 'active' : ''} ${pinned ? 'pinned' : ''}`} onClick={() => onSelect(user)}>
                  <Avatar user={user} online={!user.isGroup && online[user._id]} />
                  <div className="row-body">
                    <div className="row-top">
                      <span className="row-name">{lockedChat && '🔒 '}{user.name}{user.isBot && <span className="bot-badge">BOT</span>}{!user.isGroup && inFocus(user) && <i className="focus-dot" title="In focus mode">🎯</i>}</span>
                      {lastMessage && <span className={`row-time ${unread ? 'unread' : ''}`}>{listTime(lastMessage.createdAt)}</span>}
                    </div>
                    <div className="row-bottom">
                      {isTyping ? (
                        <span className="row-preview typing">{typingWho ? `${typingWho} is typing…` : 'typing…'}</span>
                      ) : (
                        <span className="row-preview">
                          {mine && !user.isGroup && lastMessage.type !== 'call' && !lastMessage.deleted && <Ticks status={lastMessage.status} />}
                          {mine && user.isGroup && lastMessage.type !== 'system' && 'You: '}
                          {senderName && `${senderName}: `}
                          {lastMessage ? previewText(lastMessage, me._id) : mood || (user.isGroup ? 'Group created' : '')}
                        </span>
                      )}
                      <span className="row-icons">
                        {muted && <span title="Muted" aria-label="Muted">🔕</span>}
                        {pinned && <span title="Pinned" aria-label="Pinned">📌</span>}
                      </span>
                      {mentions > 0 && <span className="badge mention" title="You were mentioned">@</span>}
                      {unread > 0 && <span className={`badge ${muted || (me.focus && !(me.focus.allowed || []).includes(user._id)) ? 'muted' : ''}`}>{unread}</span>}
                    </div>
                  </div>
                </ChatRow>
              );
            })}
          </div>
          {rowMenu && <RowMenu conv={rowMenu.conv} at={rowMenu.at} onAction={rowAction} onClose={() => setRowMenu(null)} />}
          {muteFor && <MuteDialog name={muteFor.user.name} prefs={muteFor.prefs} onClose={() => setMuteFor(null)} onPick={(v) => { onPref(muteFor.user._id, { mute: v }); setMuteFor(null); }} />}
        </>
      )}
      </div>
      <Dock view={['newgroup'].includes(view) ? 'new' : ['starred', 'support'].includes(view) ? 'profile' : view} onChange={setView} helpDot={supportKey > seenSupport && view !== 'support'} statusDot={statusUnseen && view !== 'status'} />
    </aside>
  );
}
