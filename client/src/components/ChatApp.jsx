import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API_BASE, getToken } from '../api';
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

  const peerRef = useRef(null);
  peerRef.current = peer;
  const convRef = useRef([]);
  convRef.current = conversations;
  const typingTimers = useRef({});

  const callApi = useCall(socket);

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

    const onSupport = () => setSupportKey((k) => k + 1);
    const onStatus = () => setStatusKey((k) => k + 1);

    const handlers = {
      'message:new': onNew, 'messages:delivered': onDelivered, 'messages:read': onRead, presence: onPresence, typing: onTyping,
      'conversation:read': onConvRead, 'message:patch': onPatch, 'message:removed': onRemoved, 'group:update': onGroup,
      'group:removed': onGroupRemoved, 'support:update': onSupport, 'status:new': onStatus, 'status:viewed': onStatus,
    };
    Object.entries(handlers).forEach(([e, h]) => socket.on(e, h));
    return () => Object.entries(handlers).forEach(([e, h]) => socket.off(e, h));
  }, [socket, me._id, markRead, bumpConversation]);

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

  const sendImage = async (file, caption) => {
    const form = new FormData();
    form.append('image', file);
    const t = target();
    form.append(t.group ? 'group' : 'to', peer._id);
    if (caption) form.append('caption', caption);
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
        jumpTo={jumpTo}
        onSend={sendText}
        onSendImage={sendImage}
        onSendGif={sendGif}
        onSendSticker={sendSticker}
        onSendVoice={sendVoice}
        onUserUpdate={onUserUpdate}
        onTyping={sendTyping}
        actions={actions}
        onOpenChat={openChat}
        onGroupUpdate={(g) => { setPeer(g); setConversations((cs) => cs.map((c) => (c.user._id === g._id ? { ...c, user: g } : c))); }}
        onLeftGroup={(id) => { setConversations((cs) => cs.filter((c) => c.user._id !== id)); setPeer(null); }}
        onCall={(kind) => peer && !peer.isGroup && callApi.startCall(peer, kind)}
        onBack={() => setPeer(null)}
        callBusy={!!callApi.call}
      />
      <CallScreen c={callApi} />
    </div>
  );
}
