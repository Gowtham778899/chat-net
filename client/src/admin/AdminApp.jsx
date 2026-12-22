import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_BASE } from '../api';
import AdminLogin from './AdminLogin';
import { adminApi, getAdminToken, setAdminToken, setOnExpired } from './adminApi';
import { ChatViewer, Dashboard, GroupViewer, Groups, SearchMessages, UserDetail, Users } from './pagesMain';
import { Account, Admins, Audit, Flags, Reports, Tickets, TicketView } from './pagesOps';
import { MeetingDetail, Meetings } from './pagesMeetings';
import MeetingRoom from './MeetingRoom';
import { ScreenShareHost, ScreenViewer } from './ScreenView';
// Code editor is big (CodeMirror), so it loads only when the Code pages open
const CodePage = lazy(() => import('./pagesCode').then((m) => ({ default: m.Code })));
const CodeReviewsPage = lazy(() => import('./pagesCode').then((m) => ({ default: m.CodeReviews })));
import './admin-base.css';   // shared base: reset, tokens, login form, avatars
import './admin.css';        // admin layout and pages
import './admin-glass.css';  // admin look (glass cards, tables, meetings)

const IDLE_MS = 30 * 60 * 1000;
const NAV = [
  ['/dashboard', '📊', 'Dashboard'],
  ['/users', '👥', 'Users'],
  ['/groups', '👪', 'Groups'],
  ['/flags', '🚨', 'Safety flags', 'flags'],
  ['/reports', '🚩', 'Reports', 'reports'],
  ['/tickets', '🎧', 'Support', 'tickets'],
  ['/meetings', '📅', 'Meetings', 'meetings'],
  ['/search', '🔎', 'Search messages'],
  ['/audit', '📜', 'Activity log'],
  ['/admins', '🛡️', 'Admin team', null, 'admin'],
  ['/code', '🧑‍💻', 'Code', null, null, 'code'],          // owners + admins with Code access
  ['/code-reviews', '📝', 'Code reviews', null, null, 'code'],
  ['/account', '⚙️', 'My account'],
];
const RANK = { moderator: 1, admin: 2, owner: 3 };
const canCode = (a) => a?.role === 'owner' || !!a?.codeAccess;
const onPath = (path, to) => path === to || path.startsWith(`${to}/`);

function useHashRoute() {
  const read = () => {
    const h = window.location.hash.replace(/^#/, '') || '/dashboard';
    const [path, qs] = h.split('?');
    return { path, query: new URLSearchParams(qs || '') };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((to) => { window.location.hash = to; }, []);
  return [route, go];
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.15, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.4);
  } catch { /* sound is optional */ }
}

export default function AdminApp() {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(!!getAdminToken());
  const [route, go] = useHashRoute();
  const [toasts, setToasts] = useState([]);
  const [live, setLive] = useState({ flags: 0, reports: 0, tickets: 0 });
  const [counts, setCounts] = useState({});
  const [sock, setSock] = useState(null);
  const [room, setRoom] = useState(null); // { meeting, min }
  const [viewing, setViewing] = useState(null); // admin whose screen the owner is viewing
  const [refreshKey, setRefreshKey] = useState(0); // bump to reload the open page (Refresh button)
  const lastAct = useRef(Date.now());

  const toast = useCallback((text, kind = 'ok', opts = {}) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-4), { id, text, kind, ...opts }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts.sticky ? 15000 : 4500);
  }, []);

  const logout = useCallback(async (silent) => {
    if (!silent) await adminApi('/auth/logout', { method: 'POST' }).catch(() => {});
    setAdminToken(null);
    setAdmin(null);
  }, []);

  useEffect(() => { setOnExpired(() => { setAdminToken(null); setAdmin(null); }); }, []);

  useEffect(() => {
    if (!getAdminToken()) return;
    adminApi('/auth/me').then((d) => setAdmin(d.admin)).catch(() => setAdminToken(null)).finally(() => setChecking(false));
  }, []);

  // Log out after 30 minutes without activity
  useEffect(() => {
    if (!admin) return;
    const bump = () => { lastAct.current = Date.now(); };
    const evs = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => { if (Date.now() - lastAct.current > IDLE_MS) { logout(); alert('You were logged out after 30 minutes without activity.'); } }, 30000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t); };
  }, [admin, logout]);

  // Live pop-ups
  useEffect(() => {
    if (!admin) return;
    const s = io(`${API_BASE}/admin`, { auth: { token: getAdminToken() }, transports: ['websocket', 'polling'] });
    s.on('online', (d) => setLive((l) => ({ ...l, ...d })));
    s.on('flag:new', (f) => {
      setLive((l) => ({ ...l, flags: l.flags + 1 }));
      setCounts((c) => ({ ...c, flags: (c.flags || 0) + 1 }));
      if (f.severity === 'high') beep();
      toast(`🚨 ${f.kind.toUpperCase()} (${f.severity}) — @${f.user?.username}: “${(f.snippet || '').slice(0, 80)}”`, f.severity === 'high' ? 'danger' : 'warn', { sticky: f.severity === 'high', to: '/flags' });
    });
    s.on('report:new', (r) => { setLive((l) => ({ ...l, reports: l.reports + 1 })); setCounts((c) => ({ ...c, reports: (c.reports || 0) + 1 })); toast(`🚩 New report (${r.reason}): @${r.reporter?.username} reported @${r.reported?.username}`, 'warn', { to: '/reports' }); });
    s.on('ticket:new', (t) => { setLive((l) => ({ ...l, tickets: l.tickets + 1 })); setCounts((c) => ({ ...c, tickets: (c.tickets || 0) + 1 })); toast(`🎧 New support request from @${t.user?.username}: ${t.subject}`, 'ok', { to: `/tickets/${t._id}` }); });
    s.on('ticket:reply', (t) => { setLive((l) => ({ ...l, tickets: l.tickets + 1 })); toast(`💬 @${t.user?.username} replied: ${t.subject}`, 'ok', { to: `/tickets/${t._id}` }); });
    const when = (m) => new Date(m.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const bumpMeetings = () => adminApi('/meetings/summary').then((d) => setCounts((c) => ({ ...c, meetings: d.soon }))).catch(() => {});
    s.on('meeting:invite', (m) => { bumpMeetings(); toast(`📅 ${m.by} invited you to “${m.title}” · ${when(m)}`, 'ok', { to: `/meetings/${m._id}` }); });
    s.on('meeting:updated', (m) => { bumpMeetings(); toast(`📅 “${m.title}” was changed by ${m.by} · now ${when(m)}`, 'ok', { to: `/meetings/${m._id}` }); });
    s.on('meeting:cancelled', (m) => { bumpMeetings(); toast(m.removed ? `📅 You were removed from “${m.title}”` : `📅 “${m.title}” was cancelled by ${m.by}`, 'warn', { to: m.removed ? '/meetings' : `/meetings/${m._id}` }); });
    s.on('meeting:soon', (m) => { beep(); toast(`⏰ “${m.title}” starts in 10 minutes — tap to open`, 'warn', { sticky: true, to: `/meetings/${m._id}` }); });
    s.on('meeting:live', (m) => toast(`🟢 ${m.by} opened the room for “${m.title}” — tap to join`, 'ok', { sticky: true, to: `/meetings/${m._id}` }));
    s.on('meeting:action', (d) => toast(`✅ ${d.by} gave you an action item in “${d.meeting.title}”: ${d.text}`, 'ok', { to: `/meetings/${d.meeting._id}` }));
    s.on('connect_error', () => {});
    setSock(s);
    return () => { s.disconnect(); setSock(null); };
  }, [admin, toast]);

  // Sidebar badges
  useEffect(() => {
    if (!admin) return;
    const load = () => {
      adminApi('/stats').then((d) => setCounts((c) => ({ ...c, flags: d.totals.openFlags, reports: d.totals.openReports, tickets: d.totals.openTickets }))).catch(() => {});
      adminApi('/meetings/summary').then((d) => setCounts((c) => ({ ...c, meetings: d.soon }))).catch(() => {});
    };
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [admin, route.path, refreshKey]);

  if (checking) return <div className="splash"><img src="/logo.png" alt="" width="64" height="64" /><span>Chat Net Admin</span></div>;
  if (!admin) return <AdminLogin onDone={(d) => { setAdminToken(d.token); setAdmin(d.admin); lastAct.current = Date.now(); go(d.admin.mustChangePassword ? '/account' : '/dashboard'); }} />;

  const p = route.path.split('/').filter(Boolean);
  const joinMeeting = (m) => {
    if (room && room.meeting._id === m._id) return setRoom({ ...room, min: false });
    if (room && !confirm(`Leave “${room.meeting.title}” and join “${m.title}”?`)) return;
    setRoom({ meeting: m, min: false });
  };
  const common = { go, toast, me: admin, live, query: route.query, socket: sock, onJoin: joinMeeting, onViewScreen: setViewing };
  let page;
  let title = NAV.find(([to]) => onPath(route.path, to))?.[2] || 'Dashboard';
  if (p[0] === 'users' && p[1]) { page = <UserDetail id={p[1]} {...common} />; title = 'User'; }
  else if (p[0] === 'users') page = <Users key={route.query.toString()} {...common} />;
  else if (p[0] === 'chat') { page = <ChatViewer a={p[1]} b={p[2]} {...common} />; title = 'Chat'; }
  else if (p[0] === 'groups') page = <Groups {...common} />;
  else if (p[0] === 'group') { page = <GroupViewer id={p[1]} {...common} />; title = 'Group chat'; }
  else if (p[0] === 'flags') page = <Flags {...common} />;
  else if (p[0] === 'reports') page = <Reports {...common} />;
  else if (p[0] === 'tickets' && p[1]) { page = <TicketView id={p[1]} {...common} />; title = 'Support ticket'; }
  else if (p[0] === 'tickets') page = <Tickets {...common} />;
  else if (p[0] === 'search') page = <SearchMessages {...common} />;
  else if (p[0] === 'meetings' && p[1]) { page = <MeetingDetail key={p[1]} id={p[1]} inRoom={room?.meeting._id === p[1]} {...common} />; title = 'Meeting'; }
  else if (p[0] === 'meetings') page = <Meetings key={route.query.toString()} {...common} />;
  else if (p[0] === 'audit') page = <Audit {...common} />;
  else if (p[0] === 'admins') page = <Admins {...common} />;
  else if (p[0] === 'code' && canCode(admin)) page = <Suspense fallback={<div className="adm-empty">Loading the editor…</div>}><CodePage key={route.query.toString()} {...common} /></Suspense>;
  else if (p[0] === 'code-reviews' && canCode(admin)) { page = <Suspense fallback={<div className="adm-empty">Loading…</div>}><CodeReviewsPage id={p[1]} {...common} /></Suspense>; if (p[1]) title = 'Code review'; }
  else if (p[0] === 'account') page = <Account {...common} onToken={(t, a) => { setAdminToken(t); setAdmin(a); }} onLogout={() => logout(true)} />;
  else page = <Dashboard {...common} />;

  return (
    <div className="adm">
      <aside className="adm-side">
        <div className="adm-brand"><img src="/logo.png" alt="" width="34" height="34" /><div><strong>Chat <span className="brand-net">Net</span></strong><small>Admin</small></div></div>
        <nav>
          {NAV.filter((n) => (!n[4] || RANK[admin.role] >= RANK[n[4]]) && (n[5] !== 'code' || canCode(admin))).map(([to, icon, label, countKey]) => (
            <a key={to} href={`#${to}`} className={onPath(route.path, to) || (to === '/users' && route.path.startsWith('/chat')) || (to === '/groups' && route.path.startsWith('/group/')) ? 'on' : ''}>
              <span>{icon}</span>{label}{countKey && counts[countKey] > 0 && <b className="adm-count">{counts[countKey]}</b>}
            </a>
          ))}
        </nav>
        <div className="adm-side-foot">
          <div className="adm-live"><i />{live.online ?? 0} online now</div>
          <div className="adm-me"><strong>{admin.name}</strong><small>{admin.email} · {admin.role}</small></div>
          <button onClick={() => logout()}>Log out</button>
        </div>
      </aside>
      <main className="adm-main">
        <header className="adm-top">
          <h1>{title}</h1>
          {/* Refresh: reloads this page's data and the sidebar counts, without a full page reload */}
          <button className="adm-refresh" title="Refresh this page" onClick={() => { setRefreshKey((k) => k + 1); toast('Refreshed'); }}>⟳ Refresh</button>
        </header>
        <div className="adm-scroll" key={refreshKey}>{page}</div>
      </main>
      {room && sock && (
        <MeetingRoom key={room.meeting._id} meeting={room.meeting} me={admin} socket={sock} toast={toast}
          minimised={room.min} onMinimise={() => setRoom((r) => r && { ...r, min: true })} onRestore={() => setRoom((r) => r && { ...r, min: false })}
          onClose={() => setRoom(null)} onEnded={() => setCounts((c) => ({ ...c }))} />
      )}
      {/* Screen view: the owner's viewer window, and every admin's share pop-up / red bar */}
      {viewing && sock && <ScreenViewer key={viewing._id} socket={sock} target={viewing} toast={toast} onClose={() => setViewing(null)} />}
      {sock && <ScreenShareHost socket={sock} toast={toast} />}
      <div className="adm-toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`adm-toast ${t.kind}`} onClick={() => { if (t.to) go(t.to); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.text}</div>
        ))}
      </div>
    </div>
  );
}
