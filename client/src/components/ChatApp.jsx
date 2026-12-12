import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API_BASE, getToken } from '../api';
import { makeId } from '../utils';
import Sidebar from './Sidebar';
import ChatWindow from './ChatWindow';
import CallScreen from './CallScreen';
import useCall from '../hooks/useCall';

const otherId = (m, myId) => (m.from === myId ? m.to : m.from);

export default function ChatApp({ me, onLogout, onUserUpdate }) {
  const [supportKey, setSupportKey] = useState(0); // bumps when support replies
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(true);
  const [conversations, setConversations] = useState([]);
  const [peer, setPeer] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [online, setOnline] = useState({});
  const [typing, setTyping] = useState({});
  const [lastSeen, setLastSeen] = useState({});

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
    s.on('account:logout', () => { alert('You were logged out by the Chat Net team. Please log in again.'); onLogout(); });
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
        d.conversations.forEach((c) => (next[c.user._id] = c.user.online));
        return next;
      });
    } catch (err) {
      if (err.status === 401) onLogout();
    }
  }, [onLogout]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  // Reload list after reconnecting (we may have missed messages)
  useEffect(() => {
    if (!socket) return;
    const onReconnect = () => {
      loadConversations();
      const p = peerRef.current;
      if (p) api(`/messages/with/${p._id}`).then((d) => setMessages(d.messages)).catch(() => {});
    };
    socket.io.on('reconnect', onReconnect);
    return () => socket.io.off('reconnect', onReconnect);
  }, [socket, loadConversations]);

  const markRead = useCallback(
    (peerId) => {
      if (!socket || !peerId) return;
      socket.emit('messages:read', { from: peerId });
      setConversations((cs) => cs.map((c) => (c.user._id === peerId ? { ...c, unread: 0 } : c)));
    },
    [socket]
  );

  // Put a message at the top of the chat list
  const bumpConversation = useCallback(
    async (msg) => {
      const pid = otherId(msg, me._id);
      const isActive = peerRef.current?._id === pid;
      const incoming = msg.from !== me._id;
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
        // New person messaging us (or first message we sent)
        let user = isActive ? peerRef.current : null;
        if (!user) {
          try {
            user = (await api(`/users/${pid}`)).user;
          } catch {
            return;
          }
        }
        setConversations((cs) =>
          cs.some((c) => c.user._id === pid)
            ? cs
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
      const pid = otherId(msg, me._id);
      if (peerRef.current?._id === pid) {
        setMessages((ms) => (ms.some((m) => m._id === msg._id) ? ms : [...ms, msg]));
        if (msg.from === pid && document.visibilityState === 'visible') markRead(pid);
      }
      if (msg.from === pid) setTyping((t) => ({ ...t, [pid]: false }));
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
      if (ls) setLastSeen((l) => ({ ...l, [userId]: ls }));
      if (!isOn) setTyping((t) => ({ ...t, [userId]: false }));
    };

    const onTyping = ({ from, isTyping }) => {
      setTyping((t) => ({ ...t, [from]: isTyping }));
      clearTimeout(typingTimers.current[from]);
      if (isTyping) typingTimers.current[from] = setTimeout(() => setTyping((t) => ({ ...t, [from]: false })), 5000);
    };

    const onConvRead = ({ userId }) => setConversations((cs) => cs.map((c) => (c.user._id === userId ? { ...c, unread: 0 } : c)));

    socket.on('message:new', onNew);
    socket.on('messages:delivered', onDelivered);
    socket.on('messages:read', onRead);
    socket.on('presence', onPresence);
    socket.on('typing', onTyping);
    socket.on('conversation:read', onConvRead);
    const onRemoved = ({ _id }) => {
      setMessages((ms) => ms.map((m) => (m._id === _id ? { ...m, removedByAdmin: true, text: '', type: 'text' } : m)));
      setConversations((cs) => cs.map((c) => (c.lastMessage?._id === _id ? { ...c, lastMessage: { ...c.lastMessage, removedByAdmin: true } } : c)));
    };
    const onSupport = () => setSupportKey((k) => k + 1);
    socket.on('message:removed', onRemoved);
    socket.on('support:update', onSupport);
    return () => {
      socket.off('message:removed', onRemoved);
      socket.off('support:update', onSupport);
      socket.off('message:new', onNew);
      socket.off('messages:delivered', onDelivered);
      socket.off('messages:read', onRead);
      socket.off('presence', onPresence);
      socket.off('typing', onTyping);
      socket.off('conversation:read', onConvRead);
    };
  }, [socket, me._id, markRead, bumpConversation]);

  // Mark as read when coming back to the tab
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && peerRef.current && markRead(peerRef.current._id);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [markRead]);

  // ---------- Open a chat ----------
  const openChat = useCallback(
    async (user) => {
      setPeer(user);
      // Get the latest online / last seen status (the list may be out of date)
      api(`/users/${user._id}`)
        .then(({ user: fresh }) => {
          setOnline((o) => ({ ...o, [fresh._id]: fresh.online }));
          setLastSeen((l) => ({ ...l, [fresh._id]: fresh.lastSeen }));
        })
        .catch(() => {});
      setMessages([]);
      setLoadingMsgs(true);
      try {
        const d = await api(`/messages/with/${user._id}`);
        if (peerRef.current?._id === user._id) setMessages(d.messages);
      } finally {
        if (peerRef.current?._id === user._id) setLoadingMsgs(false);
      }
      markRead(user._id);
    },
    [markRead]
  );

  // ---------- Send ----------
  const sendText = (text) => {
    if (!socket || !peer) return;
    const tempId = `temp-${makeId()}`;
    const temp = { _id: tempId, from: me._id, to: peer._id, type: 'text', text, status: 'pending', createdAt: new Date().toISOString() };
    setMessages((ms) => [...ms, temp]);
    socket.emit('message:send', { to: peer._id, text }, (res) => {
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
    form.append('to', peer._id);
    if (caption) form.append('caption', caption);
    await api('/messages/image', { method: 'POST', form });
    // the server pushes the new message to us via socket ('message:new')
  };

  const sendVoice = async (blob, duration) => {
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const form = new FormData();
    form.append('audio', blob, `voice.${ext}`);
    form.append('to', peer._id);
    form.append('duration', String(Math.round(duration)));
    const { message } = await api('/messages/voice', { method: 'POST', form });
    setMessages((ms) => (ms.some((m) => m._id === message._id) ? ms : [...ms, message]));
    bumpConversation(message);
  };

  const sendMedia = (payload) =>
    new Promise((resolve) => {
      if (!socket || !peer) return resolve();
      socket.emit('message:send', { to: peer._id, ...payload }, (res) => {
        if (res?.message) {
          setMessages((ms) => (ms.some((m) => m._id === res.message._id) ? ms : [...ms, res.message]));
          bumpConversation(res.message);
        } else alert(res?.error || 'Not sent');
        resolve();
      });
    });
  const sendGif = (gif) => sendMedia({ type: 'gif', gif: { url: gif.url, width: gif.width, height: gif.height } });
  const sendSticker = (id) => sendMedia({ type: 'sticker', sticker: id });

  const sendTyping = (isTyping) => peer && socket?.emit('typing', { to: peer._id, isTyping });

  const peerWithSeen = peer ? { ...peer, lastSeen: lastSeen[peer._id] || peer.lastSeen } : null;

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
        getSocketId={() => socket?.id}
      />
      <ChatWindow
        me={me}
        peer={peerWithSeen}
        messages={messages}
        loading={loadingMsgs}
        online={peer ? !!online[peer._id] : false}
        typing={peer ? !!typing[peer._id] : false}
        onSend={sendText}
        onSendImage={sendImage}
        onSendGif={sendGif}
        onSendSticker={sendSticker}
        onSendVoice={sendVoice}
        onUserUpdate={onUserUpdate}
        onTyping={sendTyping}
        onCall={(kind) => peer && callApi.startCall(peer, kind)}
        onBack={() => setPeer(null)}
        callBusy={!!callApi.call}
      />
      <CallScreen c={callApi} />
    </div>
  );
}
