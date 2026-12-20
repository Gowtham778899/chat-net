// The logged-in app: owns the live connection (socket), the chat list data, calls and toasts,
// and lays out Sidebar + ChatWindow. Styles: styles/layout.css
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API_BASE, getToken, hasChatLock, setChatLock, setLockedHandler, setUpgradeHandler } from '../api';
import { applyTheme, UpgradeSheet } from './Premium';
import StudyRoom from './StudyRoom';
import { QuizPlayer } from './Quiz';
import { chime, notifyBrowser } from './Study';
import { UnlockDialog } from './VibePanels';
import { makeId } from '../utils';
import Sidebar from './Sidebar';
import ChatWindow from './ChatWindow';
import CallScreen from './CallScreen';
import useCall from '../hooks/useCall';

// Which chat a message belongs to: the group, or the other person
const chatOf = (m, myId) => (m.group ? m.group : m.from === myId ? m.to : m.from);

export default function ChatApp({ me, onLogout, onUserUpdate }) {
  const [supportKey, setSupportKey] = useState(0); // bumps when support replies
  const [statusKey, setStatusKey] = useState(0); // bumps when someone posts a status
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(true);
  const [conversations, setConversations] = useState([]);
  const [peer, setPeer] = useState(null); // a person, or a group ({ isGroup: true, members, admins })
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [online, setOnline] = useState({});
  const [typing, setTyping] = useState({}); // chatId -> true (person) or userId of who's typing (group)
  const [lastSeen, setLastSeen] = useState({});
  const [jumpTo, setJumpTo] = useState(null); // message id to scroll to (from Starred)
  const [unlockFor, setUnlockFor] = useState(null); // a locked chat waiting for its PIN: { chat, focusId }
  const [catchUp, setCatchUp] = useState(null); // { chatId, unread } when you open a chat with lots of new messages
  const [toastMsg, setToastMsg] = useState('');
  const [upgrade, setUpgrade] = useState(null); // { error, feature } from a 402 answer
  const [roomId, setRoomId] = useState(null);   // open study room
  const [setId, setSetId] = useState(null);     // open quiz from a chat
  useEffect(() => { setUpgradeHandler((info) => setUpgrade(info)); return () => setUpgradeHandler(null); }, []);
  useEffect(() => { applyTheme(me.theme); }, [me.theme]);
  const toastTimer = useRef(null);
  const notify = useCallback((t) => { setToastMsg(t); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToastMsg(''), 4000); }, []);
  const meRef = useRef(me);
  meRef.current = me;
  const lockedList = () => meRef.current.lockedChats || [];

  const peerRef = useRef(null);
  peerRef.current = peer;
  const convRef = useRef([]);
  convRef.current = conversations;
  const typingTimers = useRef({});

  const callApi = useCall(socket);

  // ---------- Live location: while a share is active, send my position to the server ----------
  const socketRef = useRef(null);
  socketRef.current = socket;
  const shares = useRef(new Map()); // messageId -> { watchId, expiresAt }
  const stopShare = useCallback((id) => {
    const s = shares.current.get(String(id));
    if (!s) return;
    navigator.geolocation?.clearWatch(s.watchId);
    shares.current.delete(String(id));
  }, []);
  const startShare = useCallback((id, expiresAt) => {
    id = String(id);
    if (!navigator.geolocation || shares.current.has(id)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (new Date(expiresAt) <= new Date()) return stopShare(id);
        socketRef.current?.emit('location:update', { id, lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }, (r) => { if (r?.ended) stopShare(id); });
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
    );
    shares.current.set(id, { watchId, expiresAt });
  }, [stopShare]);
  useEffect(() => () => { for (const id of [...shares.current.keys()]) stopShare(id); }, [stopShare]);
  // Resume shares that are still running (after a refresh or reconnect)
  useEffect(() => {
    if (!socket) return;
    api('/tools/location/active').then((d) => d.shares.forEach((x) => startShare(x._id, x.expiresAt))).catch(() => {});
  }, [socket, startShare]);

  // A person's mood / focus changed: update every place that shows them
  const patchUser = useCallback((userId, patch) => {
    const upd = (u) => (u._id === userId ? { ...u, ...patch } : u);
    setConversations((cs) => cs.map((c) => ({ ...c, user: c.user.isGroup ? { ...c.user, members: c.user.members.map(upd) } : upd(c.user) })));
    setPeer((p) => (p ? (p.isGroup ? { ...p, members: p.members.map(upd) } : upd(p)) : p));
  }, []);

  // ---------- Secret chats: lock again when you leave, or after the app was hidden for a minute ----------
  const lastPeerRef = useRef(null);
  useEffect(() => {
    const prev = lastPeerRef.current;
    lastPeerRef.current = peer;
    if (prev && lockedList().includes(prev._id) && !(peer && lockedList().includes(peer._id))) setChatLock(null);
  }, [peer?._id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 60000) {
        const p = peerRef.current;
        if (p && lockedList().includes(p._id)) { setPeer(null); setMessages([]); }
        setChatLock(null);
      }
      hiddenAt = 0;
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // ---------- Connect ----------
  useEffect(() => {
    const isActive = () => document.visibilityState === 'visible';
    const s = io(API_BASE || undefined, {
      // `active` tells the server whether the app is on screen, so "online" is accurate
      auth: (cb) => cb({ token: getToken(), active: isActive() }),
      transports: ['websocket', 'polling'],
    });
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', (err) => {
      setConnected(false);
      if (err.message === 'banned') { alert('Your account has been banned by the Chat Net team.'); onLogout(); }
      else if (err.message === 'unauthorized') onLogout();
    });
    s.on('account:banned', ({ reason } = {}) => { alert(`Your account has been banned${reason ? `: ${reason}` : '.'}`); onLogout(); });
    s.on('account:logout', ({ reason } = {}) => {
      alert(reason === 'other-device' ? 'You were logged out from another device.' : 'You were logged out by the Chat Net team. Please log in again.');
      onLogout();
    });
    s.on('account:muted', ({ until, reason } = {}) => {
      const t = until ? new Date(until).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
      alert(`You can't send messages until ${t}.${reason ? `\n${reason}` : ''}`);
    });
    setSocket(s);
    return () => s.disconnect();
  }, [onLogout]);

  // Tell the server when this tab is hidden/shown → others see "online" or "last seen"
  useEffect(() => {
    if (!socket) return;
    const report = () => socket.emit('presence:state', { active: document.visibilityState === 'visible' });
    const away = () => socket.emit('presence:state', { active: false });
    document.addEventListener('visibilitychange', report);
    window.addEventListener('pagehide', away);
    window.addEventListener('pageshow', report);
    return () => {
      document.removeEventListener('visibilitychange', report);
      window.removeEventListener('pagehide', away);
      window.removeEventListener('pageshow', report);
    };
  }, [socket]);

  // ---------- Load chat list ----------
  const loadConversations = useCallback(async () => {
    try {
      const d = await api('/messages/conversations');
      setConversations(d.conversations);
      setOnline((o) => {
        const next = { ...o };
        d.conversations.forEach((c) => {
          if (c.user.isGroup) c.user.members?.forEach((u) => { if (next[u._id] === undefined) next[u._id] = u.online; });
          else next[c.user._id] = c.user.online;
        });
        return next;
      });
    } catch (err) {
      if (err.status === 401) onLogout();
    }
  }, [onLogout]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const loadMessages = (chat) => api(chat.isGroup ? `/messages/group/${chat._id}` : `/messages/with/${chat._id}`);

  // Reload list after reconnecting (we may have missed messages)
  useEffect(() => {
    if (!socket) return;
    const onReconnect = () => {
      loadConversations();
      const p = peerRef.current;
      if (p) loadMessages(p).then((d) => setMessages(d.messages)).catch(() => {});
    };
    socket.io.on('reconnect', onReconnect);
    return () => socket.io.off('reconnect', onReconnect);
  }, [socket, loadConversations]);

  const markRead = useCallback(
    (chat) => {
      if (!socket || !chat) return;
      socket.emit('messages:read', chat.isGroup ? { group: chat._id } : { from: chat._id });
      setConversations((cs) => cs.map((c) => (c.user._id === chat._id ? { ...c, unread: 0 } : c)));
    },
    [socket]
  );

  // Put a message at the top of the chat list
  const bumpConversation = useCallback(
    async (msg) => {
      const pid = chatOf(msg, me._id);
      const isActive = peerRef.current?._id === pid;
      const incoming = msg.from !== me._id && msg.type !== 'system';
      const found = convRef.current.some((c) => c.user._id === pid);
      setConversations((cs) => {
        const existing = cs.find((c) => c.user._id === pid);
        if (!existing) return cs;
        const updated = {
          ...existing,
          lastMessage: msg,
          unread: incoming && !(isActive && document.visibilityState === 'visible') ? existing.unread + 1 : existing.unread,
        };
        return [updated, ...cs.filter((c) => c.user._id !== pid)];
      });
      if (!found) {
        // New person or group messaging us (or first message we sent)
        let user = isActive ? peerRef.current : null;
        if (!user) {
          try {
            user = msg.group ? (await api(`/groups/${pid}`)).group : (await api(`/users/${pid}`)).user;
          } catch {
            return;
          }
        }
        const newer = (a, b) => !a || new Date(b.createdAt) >= new Date(a.createdAt);
        setConversations((cs) =>
          cs.some((c) => c.user._id === pid)
            ? cs.map((c) => (c.user._id === pid && newer(c.lastMessage, msg) ? { ...c, lastMessage: msg } : c))
            : [{ user, lastMessage: msg, unread: incoming && !isActive ? 1 : 0 }, ...cs]
        );
      }
    },
    [me._id]
  );

  // ---------- Live events ----------
  useEffect(() => {
    if (!socket) return;

    const onNew = (msg) => {
      const pid = chatOf(msg, me._id);
      if (peerRef.current?._id === pid) {
        setMessages((ms) => (ms.some((m) => m._id === msg._id) ? ms : [...ms, msg]));
        if (msg.from !== me._id && document.visibilityState === 'visible') markRead(peerRef.current);
      }
      if (msg.from !== me._id) setTyping((t) => (t[pid] === true || t[pid] === msg.from ? { ...t, [pid]: false } : t));
      bumpConversation(msg);
    };

    const setStatus = (match, status) => {
      const apply = (m) => (match(m) && m.status !== 'read' && m.status !== 'pending' ? { ...m, status } : m);
      setMessages((ms) => ms.map(apply));
      setConversations((cs) => cs.map((c) => (c.lastMessage ? { ...c, lastMessage: apply(c.lastMessage) } : c)));
    };

    const onDelivered = ({ to }) => setStatus((m) => m.to === to && m.from === me._id && m.status === 'sent', 'delivered');
    const onRead = ({ by }) => setStatus((m) => m.to === by && m.from === me._id, 'read');

    const onPresence = ({ userId, online: isOn, lastSeen: ls }) => {
      setOnline((o) => ({ ...o, [userId]: isOn }));
      if (ls !== undefined) setLastSeen((l) => ({ ...l, [userId]: ls }));
      if (!isOn) setTyping((t) => ({ ...t, [userId]: false }));
    };

    const onTyping = ({ from, group, isTyping }) => {
      const key = group || from;
      const val = group ? from : true;
      setTyping((t) => ({ ...t, [key]: isTyping ? val : t[key] === val ? false : t[key] }));
      clearTimeout(typingTimers.current[key]);
      if (isTyping) typingTimers.current[key] = setTimeout(() => setTyping((t) => ({ ...t, [key]: false })), 5000);
    };

    const onConvRead = ({ userId }) => setConversations((cs) => cs.map((c) => (c.user._id === userId ? { ...c, unread: 0 } : c)));

    // Reactions, edits, deletes, stars
    const onPatch = (p) => {
      if (p.hidden) {
        setMessages((ms) => ms.filter((m) => m._id !== p._id));
        return;
      }
      const { _id, to, from, group, ...rest } = p;
      if (rest.location?.ended) stopShare(_id);
      const apply = (m) => (m && m._id === _id ? { ...m, ...rest } : m);
      setMessages((ms) => ms.map(apply));
      setConversations((cs) => cs.map((c) => (c.lastMessage?._id === _id ? { ...c, lastMessage: apply(c.lastMessage) } : c)));
    };

    const onRemoved = ({ _id }) => {
      setMessages((ms) => ms.map((m) => (m._id === _id ? { ...m, removedByAdmin: true, text: '', type: 'text' } : m)));
      setConversations((cs) => cs.map((c) => (c.lastMessage?._id === _id ? { ...c, lastMessage: { ...c.lastMessage, removedByAdmin: true } } : c)));
    };

    // Group created / renamed / members changed
    const onGroup = (g) => {
      setConversations((cs) => (cs.some((c) => c.user._id === g._id) ? cs.map((c) => (c.user._id === g._id ? { ...c, user: g } : c)) : [{ user: g, lastMessage: null, unread: 0 }, ...cs]));
      if (peerRef.current?._id === g._id) setPeer(g);
      setOnline((o) => { const n = { ...o }; g.members.forEach((u) => { if (n[u._id] === undefined) n[u._id] = u.online; }); return n; });
    };
    const onGroupRemoved = ({ _id }) => {
      setConversations((cs) => cs.filter((c) => c.user._id !== _id));
      if (peerRef.current?._id === _id) {
        alert(`You're no longer in “${peerRef.current.name}”.`);
        setPeer(null);
      }
    };

    const onSchedFailed = ({ error, to, group, text }) => {
      const who = convRef.current.find((c) => c.user._id === (group || to))?.user.name;
      notify(`⏰ Your scheduled message${who ? ` to ${who}` : ''} couldn’t be sent: ${error}${text ? ` (“${text}”)` : ''}`);
    };
    const onPremium = ({ user }) => {
      if (user) {
        const was = !!meRef.current.plan?.active;
        onUserUpdate(user);
        if (user.plan?.active && !was) { notify('✨ Premium is active! Enjoy unlimited Study Buddy and more.'); chime(); }
        else if (!user.plan?.active && was) notify('Your Premium has ended.');
      } else notify('Your Premium request was updated. See Profile → Chat Net Premium.');
    };
    const onReminder = (t) => {
      const msg = `🔔 ${t.kind === 'exam' ? 'Exam' : 'Reminder'}: ${t.title}${t.subject ? ` (${t.subject})` : ''} — due ${new Date(t.due).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
      notify(msg); chime(); notifyBrowser('Chat Net reminder', msg);
    };
    const onMood = ({ userId, mood }) => userId !== me._id && patchUser(userId, { mood: mood || undefined });
    const onFocus = ({ userId, focusUntil }) => userId !== me._id && patchUser(userId, { focusUntil: focusUntil || undefined });

    const onSupport = () => setSupportKey((k) => k + 1);
    const onStatus = () => setStatusKey((k) => k + 1);

    const handlers = {
      'message:new': onNew, 'messages:delivered': onDelivered, 'messages:read': onRead, presence: onPresence, typing: onTyping,
      'conversation:read': onConvRead, 'message:patch': onPatch, 'message:removed': onRemoved, 'group:update': onGroup,
      'group:removed': onGroupRemoved, 'scheduled:failed': onSchedFailed, 'user:mood': onMood, 'user:focus': onFocus, 'premium:update': onPremium, 'study:reminder': onReminder, 'support:update': onSupport, 'status:new': onStatus, 'status:viewed': onStatus,
    };
    Object.entries(handlers).forEach(([e, h]) => socket.on(e, h));
    return () => Object.entries(handlers).forEach(([e, h]) => socket.off(e, h));
  }, [socket, me._id, markRead, bumpConversation, patchUser, notify, stopShare, onUserUpdate]);

  // Mark as read when coming back to the tab
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && peerRef.current && markRead(peerRef.current);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [markRead]);

  // ---------- Open a chat ----------
  const openChat = useCallback(
    async (chat, focusId) => {
      setJumpTo(focusId || null);
      if (peerRef.current?._id === chat._id) { if (focusId) setJumpTo(focusId); return; }
      // Secret chats need the PIN first
      if (lockedList().includes(chat._id) && !hasChatLock()) { setUnlockFor({ chat, focusId }); return; }
      const unread = convRef.current.find((c) => c.user._id === chat._id)?.unread || 0;
      setCatchUp(unread >= 10 ? { chatId: chat._id, unread } : null);
      setPeer(chat);
      if (!chat.isGroup) {
        // Get the latest online / last seen status (the list may be out of date)
        api(`/users/${chat._id}`)
          .then(({ user: fresh }) => {
            setOnline((o) => ({ ...o, [fresh._id]: fresh.online }));
            setLastSeen((l) => ({ ...l, [fresh._id]: fresh.lastSeen }));
          })
          .catch(() => {});
      }
      setMessages([]);
      setLoadingMsgs(true);
      try {
        const d = await loadMessages(chat);
        if (peerRef.current?._id === chat._id) {
          setMessages(d.messages);
          if (d.group) setPeer(d.group);
        }
      } catch (err) {
        if (chat.isGroup && err.status === 404) {
          setConversations((cs) => cs.filter((c) => c.user._id !== chat._id));
          setPeer(null);
        }
      } finally {
        if (peerRef.current?._id === chat._id) setLoadingMsgs(false);
      }
      markRead(chat);
    },
    [markRead]
  );

  // The server says a chat is locked again (token expired): ask for the PIN
  useEffect(() => {
    setLockedHandler(() => {
      const p = peerRef.current;
      if (p && lockedList().includes(p._id)) { setUnlockFor({ chat: p }); setPeer(null); setMessages([]); }
    });
    return () => setLockedHandler(null);
  }, []);

  // ---------- Send ----------
  const target = (chat = peer) => (chat.isGroup ? { group: chat._id } : { to: chat._id });

  const sendText = (text, replyTo) => {
    if (!socket || !peer) return;
    const tempId = `temp-${makeId()}`;
    const temp = {
      _id: tempId, from: me._id, ...target(), type: 'text', text, status: 'pending', createdAt: new Date().toISOString(),
      replyTo: replyTo ? { _id: replyTo._id, from: replyTo.from, type: replyTo.type, text: replyTo.text } : undefined,
    };
    setMessages((ms) => [...ms, temp]);
    socket.emit('message:send', { ...target(), text, replyTo: replyTo?._id }, (res) => {
      if (res?.message) {
        setMessages((ms) => {
          const without = ms.filter((m) => m._id !== res.message._id);
          return without.map((m) => (m._id === tempId ? res.message : m));
        });
        bumpConversation(res.message);
      } else {
        setMessages((ms) => ms.filter((m) => m._id !== tempId));
        alert(res?.error || 'Message not sent');
      }
    });
  };

  const sendImage = async (file, caption, viewOnce) => {
    const form = new FormData();
    form.append('image', file);
    const t = target();
    form.append(t.group ? 'group' : 'to', peer._id);
    if (caption) form.append('caption', caption);
    if (viewOnce) form.append('viewOnce', viewOnce);
    const { message } = await api('/messages/image', { method: 'POST', form });
    setMessages((ms) => (ms.some((m) => m._id === message._id) ? ms : [...ms, message]));
    bumpConversation(message);
  };

  const sendVoice = async (blob, duration) => {
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const form = new FormData();
    form.append('audio', blob, `voice.${ext}`);
    const t = target();
    form.append(t.group ? 'group' : 'to', peer._id);
    form.append('duration', String(Math.round(duration)));
    const { message } = await api('/messages/voice', { method: 'POST', form });
    setMessages((ms) => (ms.some((m) => m._id === message._id) ? ms : [...ms, message]));
    bumpConversation(message);
  };

  const emit = (event, data) => new Promise((resolve) => socket ? socket.emit(event, data, (r) => resolve(r || {})) : resolve({ error: 'Not connected' }));

  const sendMedia = async (payload) => {
    if (!peer) return;
    const res = await emit('message:send', { ...target(), ...payload });
    if (res.message) {
      setMessages((ms) => (ms.some((m) => m._id === res.message._id) ? ms : [...ms, res.message]));
      bumpConversation(res.message);
    } else alert(res.error || 'Not sent');
  };
  const sendGif = (gif) => sendMedia({ type: 'gif', gif: { url: gif.url, width: gif.width, height: gif.height } });
  const sendSticker = (id) => sendMedia({ type: 'sticker', sticker: id });

  // ---------- Message actions ----------
  const patchLocal = (id, patch) => setMessages((ms) => ms.map((m) => (m._id === id ? { ...m, ...patch } : m)));
  const actions = {
    react: async (m, emoji) => {
      const others = (m.reactions || []).filter((r) => r.user !== me._id);
      const mine = (m.reactions || []).find((r) => r.user === me._id);
      patchLocal(m._id, { reactions: mine?.emoji === emoji ? others : [...others, { user: me._id, emoji }] });
      const r = await emit('message:react', { id: m._id, emoji });
      if (r.error) { alert(r.error); patchLocal(m._id, { reactions: m.reactions }); }
    },
    edit: async (m, text) => {
      const r = await emit('message:edit', { id: m._id, text });
      if (r.error) alert(r.error);
      else patchLocal(m._id, { text, editedAt: new Date().toISOString() });
    },
    remove: async (m, forEveryone) => {
      const r = await emit('message:delete', { id: m._id, forEveryone });
      if (r.error) return alert(r.error);
      if (forEveryone) patchLocal(m._id, { deleted: true, text: '', reactions: [] });
      else setMessages((ms) => ms.filter((x) => x._id !== m._id));
    },
    star: async (m) => {
      patchLocal(m._id, { starred: !m.starred });
      const r = await emit('message:star', { id: m._id, on: !m.starred });
      if (r.error) { alert(r.error); patchLocal(m._id, { starred: m.starred }); }
    },
    forward: async (m, chats) => {
      let failed = 0;
      for (const c of chats) {
        const r = await emit('message:send', { ...target(c), forwardOf: m._id });
        if (r.message) {
          bumpConversation(r.message);
          if (peerRef.current?._id === c._id) setMessages((ms) => (ms.some((x) => x._id === r.message._id) ? ms : [...ms, r.message]));
        } else failed++;
      }
      if (failed) alert(`${failed} chat${failed > 1 ? 's' : ''} couldn’t receive the forward.`);
    },
  };

  // Poll / to-do / expense / live-location helpers
  const addMessage = (message) => {
    setMessages((ms) => (ms.some((m) => m._id === message._id) ? ms : [...ms, message]));
    bumpConversation(message);
  };
  const toolCall = async (path, body) => {
    try { return await api(path, { method: 'POST', body: body || {} }); }
    catch (e) { alert(e.message); return null; }
  };
  const tools = {
    added: (message) => { addMessage(message); if (message.type === 'location') startShare(message._id, message.location.expiresAt); },
    vote: async (m, i) => { const d = await toolCall(`/tools/poll/${m._id}/vote`, { option: i }); if (d?.poll) patchLocal(m._id, { poll: d.poll }); },
    toggle: async (m, i) => { const d = await toolCall(`/tools/todo/${m._id}/toggle`, { index: i }); if (d?.todo) patchLocal(m._id, { todo: d.todo }); },
    addItem: async (m, text) => { const d = await toolCall(`/tools/todo/${m._id}/add`, { text }); if (d?.todo) patchLocal(m._id, { todo: d.todo }); },
    settle: async (m, user) => { const d = await toolCall(`/tools/expense/${m._id}/settle`, { user }); if (d?.expense) patchLocal(m._id, { expense: d.expense }); },
    stopLocation: async (m) => { const d = await toolCall(`/tools/location/${m._id}/stop`); stopShare(m._id); if (d?.location) patchLocal(m._id, { location: { ...m.location, ...d.location } }); },
    patch: (id, fields) => patchLocal(id, fields),
    markOpened: (m) => patchLocal(m._id, { viewOnce: { ...m.viewOnce, openedBy: [...new Set([...(m.viewOnce.openedBy || []), me._id])] } }),
  };

  const sendTyping = (isTyping) => peer && socket?.emit('typing', { ...target(), isTyping });

  const peerWithSeen = peer && !peer.isGroup ? { ...peer, lastSeen: lastSeen[peer._id] !== undefined ? lastSeen[peer._id] : peer.lastSeen } : peer;

  return (
    <div className="app">
      {!connected && <div className="conn-banner">Connecting to Chat Net…</div>}
      <Sidebar
        me={me}
        conversations={conversations}
        activeId={peer?._id}
        onSelect={openChat}
        online={online}
        typing={typing}
        onLogout={onLogout}
        hidden={!!peer}
        onCall={(user, kind) => callApi.startCall(user, kind)}
        callBusy={!!callApi.call}
        onUserUpdate={onUserUpdate}
        supportKey={supportKey}
        statusKey={statusKey}
        onOpenLocked={(chat) => setUnlockFor({ chat })}
        onJoinRoom={setRoomId}
        getSocketId={() => socket?.id}
      />
      <ChatWindow
        me={me}
        peer={peerWithSeen}
        messages={messages}
        loading={loadingMsgs}
        online={peer && !peer.isGroup ? !!online[peer._id] : false}
        onlineMap={online}
        typing={peer ? typing[peer._id] || false : false}
        conversations={conversations}
        notify={notify}
        jumpTo={jumpTo}
        onSend={sendText}
        onSendImage={sendImage}
        onSendGif={sendGif}
        onSendSticker={sendSticker}
        onSendVoice={sendVoice}
        onUserUpdate={onUserUpdate}
        onTyping={sendTyping}
        actions={actions}
        tools={tools}
        onJoinRoom={setRoomId}
        onOpenSet={setSetId}
        catchUp={catchUp && peer && catchUp.chatId === peer._id ? catchUp : null}
        onDismissCatchUp={() => setCatchUp(null)}
        onOpenChat={openChat}
        onGroupUpdate={(g) => { setPeer(g); setConversations((cs) => cs.map((c) => (c.user._id === g._id ? { ...c, user: g } : c))); }}
        onLeftGroup={(id) => { setConversations((cs) => cs.filter((c) => c.user._id !== id)); setPeer(null); }}
        onCall={(kind) => peer && !peer.isGroup && callApi.startCall(peer, kind)}
        onBack={() => setPeer(null)}
        callBusy={!!callApi.call}
      />
      <CallScreen c={callApi} />
      {unlockFor && <UnlockDialog chat={unlockFor.chat} onClose={() => setUnlockFor(null)} onUnlocked={(c) => { const f = unlockFor.focusId; setUnlockFor(null); openChat(c, f); }} />}
      {upgrade && <UpgradeSheet info={upgrade} onClose={() => setUpgrade(null)} />}
      {roomId && socket && <StudyRoom id={roomId} me={me} socket={socket} onClose={() => setRoomId(null)} />}
      {setId && <QuizPlayer id={setId} onClose={() => setSetId(null)} />}
      {toastMsg && <div className="app-toast" role="status" onClick={() => setToastMsg('')}>{toastMsg}</div>}
    </div>
  );
}
