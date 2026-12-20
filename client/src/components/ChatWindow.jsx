// The open chat: header, message list, reply bar and composer (typing box, voice recording, attach menu).
// Styles: styles/chat.css
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Avatar from './Avatar';
import Bubble from './MessageBubble';
import GroupInfo from './GroupInfo';
import Camera from './Camera';
import { ForwardDialog, MessageMenu, ReactionsSheet } from './ChatDialogs';
import MediaPicker from './MediaPicker';
import { api, setChatLock, downloadFile } from '../api';
import { isPremium, PremiumBadge } from './Premium';
import { ShareSetDialog } from './Quiz';
import { exportChat } from './exportChat';
import Modal from './Modal';
import { PhotoSendDialog, ViewOnceViewer } from './ViewOnce';
import { SmartReplySheet, TranslateSheet, CatchUpSheet } from './AiSheets';
import { ScheduleDialog, ScheduledList } from './ScheduleDialog';
import { PollDialog, TodoDialog, ExpenseDialog, LocationDialog, BalancesSheet } from './Tools';
import { SetPinDialog } from './VibePanels';
import { moodLine, inFocus, whenText } from '../utils';
import AIAgent from './AIAgent';
import ReportDialog from './ReportDialog';
import useVoiceRecorder, { MAX_SECONDS } from '../hooks/useVoiceRecorder';
import { dayLabel, formatDuration, lastSeenText, memberNames, nameColor, shrinkImage } from '../utils';
import { AttachIcon, CameraIcon, BackIcon, ChevronIcon, CloseIcon, EditIcon, MicIcon, PhoneIcon, ReplyIcon, SearchIcon, SendIcon, SmileIcon, TrashIcon, VideoIcon } from './Icons';

export default function ChatWindow({ me, peer, messages, loading, online, onlineMap = {}, typing, conversations = [], notify = () => {}, tools, onJoinRoom, onOpenSet, catchUp, onDismissCatchUp, jumpTo, onSend, onSendImage, onSendGif, onSendSticker, onSendVoice, onTyping, onCall, onBack, callBusy, onUserUpdate, actions, onOpenChat, onGroupUpdate, onLeftGroup }) {
  const isGroup = !!peer?.isGroup;
  const [menu, setMenu] = useState(null); // { m, anchor }
  const [reactFor, setReactFor] = useState(null);
  const [forwardMsg, setForwardMsg] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [info, setInfo] = useState(false);
  const [camera, setCamera] = useState(false);
  const [search, setSearch] = useState(null); // { q, idx }
  const [flashId, setFlashId] = useState(null);
  const [attachMenu, setAttachMenu] = useState(false);
  const [dialog, setDialog] = useState(null); // 'poll' | 'todo' | 'expense' | 'location' | 'schedule' | 'scheduled' | 'catchup' | 'balances' | 'pin'
  const [pendingFile, setPendingFile] = useState(null);
  const [onceView, setOnceView] = useState(null);
  const [smartFor, setSmartFor] = useState(null);
  const [translateFor, setTranslateFor] = useState(null);
  const [translations, setTranslations] = useState({}); // messageId -> { text, to, from }
  const [schedCount, setSchedCount] = useState(0);
  const [scheduleText, setScheduleText] = useState('');
  // Everyone we might need a name / photo for
  const people = useMemo(() => {
    const map = new Map();
    if (peer?.isGroup) peer.members?.forEach((u) => map.set(u._id, u));
    else if (peer) map.set(peer._id, peer);
    map.set(me._id, me);
    return map;
  }, [peer, me]);
  const [text, setText] = useState('');
  const [viewer, setViewer] = useState(null);
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef(null);
  const fileRef = useRef(null);
  const docRef = useRef(null);
  const inputRef = useRef(null);
  const typingTimer = useRef(null);
  const isTypingRef = useRef(false);
  const [picker, setPicker] = useState(false);
  const [, setTick] = useState(0);
  const voice = useVoiceRecorder();
  const [reporting, setReporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const blockedByMe = !!(peer && me.blocked?.includes(peer._id));
  const toggleBlock = async () => {
    setMenuOpen(false);
    if (!blockedByMe && !confirm(`Block ${peer.name}? They won't be able to message or call you.`)) return;
    try {
      const d = await api(`/account/block/${peer._id}`, { method: blockedByMe ? 'DELETE' : 'POST' });
      onUserUpdate?.(d.user);
    } catch (e) { alert(e.message); }
  };
  const locked = !!peer && (me.lockedChats || []).includes(peer._id);
  const lockChat = async () => {
    try { const d = await api(`/secret/lock/${peer._id}`, { method: 'POST' }); onUserUpdate?.(d.user); notify('🔒 Chat locked. It will ask for your PIN next time.'); }
    catch (e) { alert(e.message); }
  };
  const toggleLock = async () => {
    setMenuOpen(false);
    if (locked) {
      try { const d = await api(`/secret/lock/${peer._id}`, { method: 'DELETE' }); onUserUpdate?.(d.user); notify('🔓 Lock removed.'); }
      catch (e) { alert(e.message); }
    } else if (!me.hasChatPin) setDialog('pin');
    else lockChat();
  };
  const [sendingVoice, setSendingVoice] = useState(false);

  const startVoice = async () => {
    try {
      setPicker(false);
      stopTyping();
      await voice.start();
    } catch (err) {
      alert(err.name === 'NotAllowedError' ? 'Please allow the microphone to send voice messages.' : err.message);
    }
  };

  const finishVoice = async () => {
    const res = await voice.stop();
    if (!res || res.duration < 0.8) return; // too short, ignore
    setSendingVoice(true);
    try {
      await onSendVoice(res.blob, res.duration);
    } catch (err) {
      alert(err.message || 'Voice message not sent');
    } finally {
      setSendingVoice(false);
    }
  };

  // Send automatically at the maximum length
  useEffect(() => {
    if (voice.recording && voice.seconds >= (isPremium(me) ? 1800 : MAX_SECONDS)) finishVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.seconds]);

  // Stop recording if you switch chats
  useEffect(() => voice.cancel, [peer?._id, voice.cancel]);

  // Refresh "last seen today at …" text every minute
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  // Keep the newest message in view by scrolling only the message list (never the page).
  // If you scrolled up to read old messages, new ones don't yank you down — unless you sent them.
  const listRef = useRef(null);
  const nearBottom = useRef(true);
  const lastPeer = useRef(null);
  const onListScroll = () => {
    const el = listRef.current;
    if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const changedChat = lastPeer.current !== peer?._id;
    lastPeer.current = peer?._id;
    const last = messages[messages.length - 1];
    if (changedChat || nearBottom.current || last?.from === me._id) {
      el.scrollTop = el.scrollHeight;
      nearBottom.current = true;
    }
  }, [messages.length, peer?._id, typing, me._id]);

  // Images/GIFs load after render and make the list taller: stay at the bottom
  const stickOnLoad = () => {
    const el = listRef.current;
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    setText('');
    setPicker(false);
    setReplyTo(null);
    setEditing(null);
    setInfo(false);
    setSearch(null);
    setMenu(null);
    setDialog(null); setAttachMenu(false); setSmartFor(null); setTranslateFor(null); setTranslations({}); setOnceView(null);
    inputRef.current?.focus();
    if (peer) api(`/scheduled?chat=${peer._id}`).then((d) => setSchedCount(d.scheduled?.length || 0)).catch(() => setSchedCount(0));
    else setSchedCount(0);
  }, [peer?._id]);

  // Scroll to a message and flash it (tap a quote, search, or open from Starred)
  const goTo = (id) => {
    const el = listRef.current?.querySelector(`[data-mid="${id}"]`);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashId(id);
    setTimeout(() => setFlashId((f) => (f === id ? null : f)), 1600);
    return true;
  };
  useEffect(() => {
    if (jumpTo && !loading) requestAnimationFrame(() => goTo(jumpTo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTo, loading, messages.length > 0]);

  // Search inside this chat
  const q = search?.q?.trim().toLowerCase() || '';
  const hits = useMemo(() => (q.length >= 2 ? messages.filter((m) => !m.deleted && m.text?.toLowerCase().includes(q)).map((m) => m._id) : []), [q, messages]);
  useEffect(() => {
    if (hits.length) goTo(hits[Math.min(search.idx, hits.length - 1)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, search?.idx, hits.length]);
  const step = (d) => setSearch((s) => ({ ...s, idx: (s.idx + d + hits.length) % hits.length }));

  const startEdit = (m) => { setEditing(m); setReplyTo(null); setText(m.text); requestAnimationFrame(() => inputRef.current?.focus()); };
  const cancelEdit = () => { setEditing(null); setText(''); };

  // Put the emoji where the cursor is
  const insertEmoji = (emoji) => {
    const input = inputRef.current;
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      const pos = start + emoji.length;
      input.setSelectionRange(pos, pos);
    });
  };

  const stopTyping = () => {
    clearTimeout(typingTimer.current);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTyping(false);
    }
  };

  const handleChange = (e) => {
    setText(e.target.value);
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      onTyping(true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1800);
  };

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  const send = (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (editing) {
      if (t !== editing.text) actions.edit(editing, t);
      setEditing(null);
    } else {
      onSend(t, replyTo);
      setReplyTo(null);
    }
    setText('');
    setPicker(false);
    stopTyping();
    inputRef.current?.focus();
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { setPendingFile(await shrinkImage(file)); } catch (err) { alert(err.message); }
  };
  const sendPending = async (file, caption, mode) => {
    setUploading(true);
    try {
      await onSendImage(file, caption, mode);
      setText('');
    } finally {
      setUploading(false);
    }
  };

  if (!peer) {
    return (
      <section className="chat-window empty">
        <div className="welcome">
          <img className="brand-mark" src="/logo.svg" alt="" width="72" height="72" />
          <h2>Chat Net for Web</h2>
          <p>Send messages, photos, and make voice & video calls.<br />Pick a chat on the left or start a new one.</p>
          <small>🔒 Your calls go directly between browsers.</small>
        </div>
      </section>
    );
  }

  const typingName = isGroup && typing ? people.get(typing)?.name?.split(' ')[0] : null;
  const status = isGroup
    ? typingName ? `${typingName} is typing…` : memberNames(peer, me._id)
    : typing ? 'typing…' : online ? 'online' : lastSeenText(peer.lastSeen);
  const amAdmin = isGroup && peer.admins?.includes(me._id);
  const cantSend = isGroup && peer.onlyAdminsSend && !amAdmin;
  const replyName = (m) => (m.from === me._id ? 'You' : people.get(m.from)?.name || peer.name);
  const previewOf = (m) => m.text || { image: '📷 Photo', gif: '🎞️ GIF', sticker: '✨ Sticker', audio: '🎤 Voice message' }[m.type] || 'Message';

  const toolsW = {
    ...tools, openOnce: setOnceView,
    download: (m) => downloadFile(`/messages/file/${m.file.key}`, m.file.name).catch((e) => alert(e.message)),
    openSet: (id) => onOpenSet(id),
    joinRoom: (id) => onJoinRoom(id),
  };
  const transcribe = async (m) => {
    notify('📝 Making a transcript…');
    try { const d = await api(`/study/transcribe/${m._id}`, { method: 'POST' }); tools.patch(m._id, { transcript: d.transcript }); notify('📝 Transcript ready — tap “Transcript” under the voice message.'); }
    catch (e) { if (!e.upgrade) alert(e.message); }
  };
  const sendDoc = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) return alert('Documents can be up to 25 MB.');
    const form = new FormData(); form.append('file', f); form.append(isGroup ? 'group' : 'to', peer._id);
    if (text.trim()) form.append('caption', text.trim());
    setUploading(true);
    try { const d = await api('/messages/file', { method: 'POST', form }); tools.added(d.message); setText(''); }
    catch (err) { if (!err.upgrade) alert(err.message); } finally { setUploading(false); }
  };
  const startRoom = async () => {
    try { const d = await api('/study/rooms', { method: 'POST', body: { ...(isGroup ? { group: peer._id } : { to: peer._id }), name: `${isGroup ? peer.name : 'Study'} room` } }); tools.added(d.message); onJoinRoom(d.room.id); }
    catch (e) { if (!e.upgrade) alert(e.message); }
  };
  const lastMsg = messages[messages.length - 1];
  const canIdeas = !!lastMsg && lastMsg.from !== me._id && lastMsg.type === 'text' && !!lastMsg.text && !lastMsg.deleted && !lastMsg.auto && !lastMsg.removedByAdmin && !blockedByMe && !cantSend;

  let lastDay = null;

  return (
    <section className={`chat-window ${(replyTo || editing) ? 'has-reply' : ''}`}>
      {reporting && <ReportDialog user={peer} onClose={() => setReporting(false)} />}
      {search ? (
        <header className="chat-header search-head">
          <button className="icon-btn back-btn show" onClick={() => setSearch(null)} aria-label="Close search"><BackIcon /></button>
          <div className="search-bar in-head">
            <SearchIcon />
            <input autoFocus value={search.q} onChange={(e) => setSearch({ q: e.target.value, idx: 0 })} placeholder="Search this chat" onKeyDown={(e) => { if (e.key === 'Enter' && hits.length) step(e.shiftKey ? 1 : -1); if (e.key === 'Escape') setSearch(null); }} />
          </div>
          <span className="search-count">{q.length >= 2 ? (hits.length ? `${hits.length - Math.min(search.idx, hits.length - 1)}/${hits.length}` : '0') : ''}</span>
          <button className="icon-btn" disabled={!hits.length} onClick={() => step(-1)} aria-label="Older match"><ChevronIcon dir="up" size={20} /></button>
          <button className="icon-btn" disabled={!hits.length} onClick={() => step(1)} aria-label="Newer match"><ChevronIcon size={20} /></button>
        </header>
      ) : (
      <header className="chat-header">
        <button className="icon-btn back-btn" onClick={onBack} aria-label="Back to chats"><BackIcon /></button>
        <button className="chat-head-main" onClick={() => isGroup && setInfo(true)} disabled={!isGroup} aria-label={isGroup ? 'Group info' : undefined}>
          <Avatar user={peer} size={40} />
          <div className="chat-title">
            <strong>{peer.name}{!isGroup && peer.premium && <> <PremiumBadge small /></>}</strong>
            <small className={typing ? 'typing' : online ? 'is-online' : ''}>{status}</small>
            {!isGroup && inFocus(peer) && <small className="focus-tag">🎯 In focus mode · may reply late</small>}
            {!isGroup && moodLine(peer) && <small className="mood-tag">{moodLine(peer)}</small>}
          </div>
        </button>
        <div className="header-actions">
          {!isGroup && <button className="icon-btn" onClick={() => onCall('video')} disabled={callBusy} aria-label="Video call" title="Video call"><VideoIcon size={22} /></button>}
          {!isGroup && <button className="icon-btn" onClick={() => onCall('voice')} disabled={callBusy} aria-label="Voice call" title="Voice call"><PhoneIcon size={20} /></button>}
          <div className="chat-menu-wrap">
            <button className="icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="More options" title="More"><span className="kebab" aria-hidden="true">⋮</span></button>
            {menuOpen && (
              <>
                <div className="chat-menu-back" onClick={() => setMenuOpen(false)} />
                <div className="chat-menu" role="menu">
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setSearch({ q: '', idx: 0 }); }}>🔍 Search</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDialog('catchup'); }}>✨ Catch me up</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDialog('scheduled'); }}>⏰ Scheduled messages{schedCount ? ` (${schedCount})` : ''}</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDialog('balances'); }}>💸 Who owes whom</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); exportChat(peer, isGroup).catch((e) => !e.upgrade && alert(e.message)); }}>🖨️ Export chat (PDF) ✨</button>
                  <button role="menuitem" onClick={toggleLock}>{locked ? '🔓 Remove lock' : '🔒 Lock chat'}</button>
                  {isGroup ? (
                    <button role="menuitem" onClick={() => { setMenuOpen(false); setInfo(true); }}>👥 Group info</button>
                  ) : (
                    <>
                      <button role="menuitem" onClick={toggleBlock}>{blockedByMe ? '✅ Unblock' : '🚫 Block'} {peer.name}</button>
                      <button role="menuitem" className="danger" onClick={() => { setMenuOpen(false); setReporting(true); }}>⚑ Report {peer.name}</button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      )}

      {catchUp && !loading && (
        <div className="catchup-bar">
          <span>✨ {catchUp.unread} new messages</span>
          <button onClick={() => { setDialog('catchup'); onDismissCatchUp(); }}>Catch me up</button>
          <button className="x" onClick={onDismissCatchUp} aria-label="Dismiss">✕</button>
        </div>
      )}
      <div className="messages" ref={listRef} onScroll={onListScroll} onLoadCapture={stickOnLoad}>
        {loading && <div className="system-pill">Loading messages…</div>}
        {/* Security note at the top of every chat (styles: chat.css, .secure-note).
            Keep the wording honest: messages are encrypted on the way (HTTPS),
            not end-to-end, because the server stores them. */}
        {!loading && (
          <div className="secure-note">
            <span aria-hidden="true">🔒</span> Messages are encrypted in transit.
          </div>
        )}
        {!loading && messages.length === 0 && (
          <div className="system-pill">{isGroup ? `Say hi 👋 to everyone in ${peer.name}.` : `Say hi 👋 to ${peer.name}.`}</div>
        )}
        {messages.map((m, i) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          const prev = messages[i - 1];
          const showName = isGroup && (showDay || !prev || prev.from !== m.from || prev.type === 'system');
          return (
            <Fragment key={m._id}>
              {showDay && <div className="day-pill">{day}</div>}
              <Bubble
                m={m} mine={m.from === me._id} me={me} peer={peer} people={people} tools={toolsW}
                translation={translations[m._id]} onHideTranslation={(id) => setTranslations((t) => { const n = { ...t }; delete n[id]; return n; })}
                sender={people.get(m.from) || (isGroup ? { _id: m.from, name: 'Former member' } : peer)}
                showName={showName}
                onImage={setViewer}
                onMenu={(msg, anchor) => setMenu({ m: msg, anchor })}
                onReactions={setReactFor}
                onQuote={(id) => { if (!goTo(id)) alert('That message isn’t loaded or was deleted.'); }}
                q={hits.includes(m._id) ? q : ''}
                flash={flashId === m._id}
              />
            </Fragment>
          );
        })}
        {typing && (
          <div className="msg-row">
            <div className="bubble typing-bubble">
              {typingName && <small className="sender-name" style={{ color: nameColor(typing) }}>{typingName}</small>}
              <span /><span /><span />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {picker && (
        <MediaPicker
          onEmoji={insertEmoji}
          onGif={(g) => {
            onSendGif(g);
            setPicker(false);
          }}
          onSticker={(id) => {
            onSendSticker(id);
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}

      {canIdeas && !replyTo && !editing && !text && (
        <div className="ideas-row"><button type="button" onClick={() => setSmartFor(lastMsg)}>✨ Reply ideas</button></div>
      )}
      <AIAgent
        peer={peer}
        messages={messages}
        myId={me._id}
        onUse={(t) => {
          setText(t);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
        onSend={(t) => onSend(t)}
      />

      {(replyTo || editing) && !blockedByMe && !cantSend && (
        <div className="reply-bar">
          <span className="reply-ic">{editing ? <EditIcon size={18} /> : <ReplyIcon size={18} />}</span>
          <div className="reply-body" style={{ borderColor: editing || replyTo.from === me._id ? 'var(--accent)' : nameColor(replyTo.from) }}>
            <strong>{editing ? 'Edit message' : `Replying to ${replyName(replyTo)}`}</strong>
            <span>{previewOf(editing || replyTo)}</span>
          </div>
          <button className="icon-btn" onClick={() => (editing ? cancelEdit() : setReplyTo(null))} aria-label="Cancel"><CloseIcon size={18} /></button>
        </div>
      )}
      {blockedByMe && !isGroup ? (
        <div className="blocked-bar">You blocked {peer.name}. <button onClick={toggleBlock}>Unblock</button></div>
      ) : cantSend ? (
        <div className="blocked-bar">Only admins can send messages to this group.</div>
      ) : (
      <form className={`composer ${voice.recording ? 'recording' : ''}`} onSubmit={send}>
        {voice.recording ? (
          <>
            <button type="button" className="icon-btn rec-cancel" onClick={voice.cancel} aria-label="Delete recording" title="Delete"><TrashIcon /></button>
            <div className="rec-bar">
              <span className="rec-dot" style={{ transform: `scale(${1 + Math.min(voice.level, 1) * 0.6})` }} />
              <span className="rec-time">{formatDuration(voice.seconds)}</span>
              <div className="rec-wave" aria-hidden="true">
                {Array.from({ length: 24 }, (_, i) => (
                  <i key={i} style={{ animationDelay: `${(i % 8) * 0.09}s`, height: `${30 + Math.min(voice.level, 1) * 70 * (0.4 + ((i * 37) % 10) / 16)}%` }} />
                ))}
              </div>
              <span className="rec-hint">Recording…</span>
            </div>
            <button type="button" className="send-btn" onClick={finishVoice} aria-label="Send voice message"><SendIcon /></button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`icon-btn picker-toggle ${picker ? 'on' : ''}`}
              onClick={() => setPicker((v) => !v)}
              aria-label="Emoji, GIFs and stickers"
              title="Emoji, GIFs and stickers"
            >
              <SmileIcon />
            </button>
            <div className="attach-wrap">
              <button type="button" className={`icon-btn ${attachMenu ? 'on' : ''}`} onClick={() => setAttachMenu((v) => !v)} disabled={uploading} aria-label="Attach" title="Attach">
                <AttachIcon />
              </button>
              {attachMenu && (
                <>
                  <div className="chat-menu-back" onClick={() => setAttachMenu(false)} />
                  <div className="attach-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); fileRef.current?.click(); }}>🖼️ Photo</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); setDialog('poll'); }}>📊 Poll</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); setDialog('todo'); }}>✅ To-do list</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); setDialog('expense'); }}>💸 Split expense</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); setDialog('location'); }}>📍 Live location</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); setScheduleText(text.trim()); setDialog('schedule'); }}>⏰ Schedule message</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); docRef.current?.click(); }}>📄 Document ✨</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); setDialog('shareset'); }}>🧠 Share a quiz</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); startRoom(); }}>🎥 Study room ✨</button>
                  </div>
                </>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickFile} />
            <input ref={docRef} type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.odp,.ods,.rtf,.txt,.csv,.md,.zip" hidden onChange={sendDoc} />
            {!text.trim() && !editing && <button type="button" className="icon-btn cam-open" onClick={() => { setPicker(false); stopTyping(); setCamera(true); }} disabled={uploading} aria-label="Camera" title="Camera">
              <CameraIcon />
            </button>}
            <input
              ref={inputRef}
              className="composer-input"
              value={text}
              onChange={handleChange}
              placeholder={uploading ? 'Sending photo…' : sendingVoice ? 'Sending voice message…' : editing ? 'Edit message' : 'Type a message'}
              onKeyDown={(e) => { if (e.key === 'Escape') { if (editing) cancelEdit(); else setReplyTo(null); } }}
              maxLength={4000}
            />
            {text.trim() && !editing && <button type="button" className="icon-btn sched-btn" onClick={() => { setScheduleText(text.trim()); setDialog('schedule'); }} aria-label="Schedule this message" title="Send later">⏰</button>}
            {text.trim() || editing ? (
              <button className="send-btn" aria-label="Send"><SendIcon /></button>
            ) : (
              <button type="button" className="send-btn mic" onClick={startVoice} disabled={sendingVoice} aria-label="Record voice message" title="Voice message">
                <MicIcon size={22} />
              </button>
            )}
          </>
        )}
      </form>
      )}

      {camera && (
        <Camera
          title={`Send to ${peer.name}`}
          onClose={() => setCamera(false)}
          modes
          onDone={async (file, caption, mode) => { await onSendImage(file, caption, mode); setCamera(false); }}
        />
      )}
      {menu && (
        <MessageMenu
          m={menu.m} anchor={menu.anchor} me={me}
          onClose={() => setMenu(null)}
          onReact={(e) => { actions.react(menu.m, e); setMenu(null); }}
          onReply={() => { setReplyTo(menu.m); setEditing(null); setMenu(null); requestAnimationFrame(() => inputRef.current?.focus()); }}
          onCopy={() => { navigator.clipboard?.writeText(menu.m.text).catch(() => {}); setMenu(null); }}
          onSmart={() => { setSmartFor(menu.m); setMenu(null); }}
          onTranslate={() => { setTranslateFor(menu.m); setMenu(null); }}
          onTranscript={() => { transcribe(menu.m); setMenu(null); }}
          onForward={() => { setForwardMsg(menu.m); setMenu(null); }}
          onStar={() => { actions.star(menu.m); setMenu(null); }}
          onEdit={() => { startEdit(menu.m); setMenu(null); }}
          onDelete={(all) => { actions.remove(menu.m, all); if (editing?._id === menu.m._id) cancelEdit(); if (replyTo?._id === menu.m._id) setReplyTo(null); setMenu(null); }}
        />
      )}
      {reactFor && <ReactionsSheet m={messages.find((x) => x._id === reactFor._id) || reactFor} me={me} people={people} onClose={() => setReactFor(null)} onRemove={(e) => actions.react(reactFor, e)} />}
      {forwardMsg && <ForwardDialog m={forwardMsg} conversations={conversations} onClose={() => setForwardMsg(null)} onSend={(chats) => actions.forward(forwardMsg, chats)} />}
      {info && isGroup && (
        <GroupInfo
          group={peer} me={me} online={onlineMap}
          onClose={() => setInfo(false)}
          onUpdate={onGroupUpdate}
          onLeft={(id) => { setInfo(false); onLeftGroup(id); }}
          onMessage={(u) => { setInfo(false); onOpenChat(u); }}
        />
      )}

      {pendingFile && <PhotoSendDialog file={pendingFile} caption={text.trim()} onClose={() => setPendingFile(null)} onSend={sendPending} />}
      {onceView && <ViewOnceViewer m={onceView} onClose={() => { tools.markOpened(onceView); setOnceView(null); }} />}
      {smartFor && <SmartReplySheet m={smartFor} onClose={() => setSmartFor(null)} onUse={(t) => { setText(t); setSmartFor(null); requestAnimationFrame(() => inputRef.current?.focus()); }} />}
      {translateFor && <TranslateSheet m={translateFor} onClose={() => setTranslateFor(null)} onDone={(id, t) => setTranslations((x) => ({ ...x, [id]: t }))} />}
      {dialog === 'catchup' && <CatchUpSheet peer={peer} limit={catchUp?.unread || 40} onClose={() => setDialog(null)} />}
      {dialog === 'poll' && <PollDialog peer={peer} onClose={() => setDialog(null)} onCreated={tools.added} />}
      {dialog === 'todo' && <TodoDialog peer={peer} onClose={() => setDialog(null)} onCreated={tools.added} />}
      {dialog === 'expense' && <ExpenseDialog peer={peer} me={me} onClose={() => setDialog(null)} onCreated={tools.added} />}
      {dialog === 'location' && <LocationDialog peer={peer} onClose={() => setDialog(null)} onStart={tools.added} />}
      {dialog === 'balances' && <BalancesSheet peer={peer} me={me} people={people} onClose={() => setDialog(null)} />}
      {dialog === 'schedule' && <ScheduleDialog peer={peer} text={scheduleText} onClose={() => setDialog(null)} onScheduled={(when) => { setDialog(null); setText(''); setSchedCount((n) => n + 1); notify(`⏰ Scheduled for ${whenText(when)}`); }} />}
      {dialog === 'scheduled' && <ScheduledList peer={peer} onClose={() => setDialog(null)} onChanged={(n) => setSchedCount(n)} />}
      {dialog === 'shareset' && <PickSetDialog peer={peer} conversations={conversations} onClose={() => setDialog(null)} onShared={tools.added} />}
      {dialog === 'pin' && <SetPinDialog onClose={() => setDialog(null)} onDone={(user, token) => { onUserUpdate?.(user); if (token) setChatLock(token); setDialog(null); lockChat(); }} />}

      {viewer && (
        <div className="viewer" onClick={() => setViewer(null)}>
          <button className="icon-btn light viewer-close" aria-label="Close"><CloseIcon /></button>
          <img src={viewer} alt="" />
        </div>
      )}
    </section>
  );
}

// Pick one of my quizzes and share it into this chat
function PickSetDialog({ peer, onClose, onShared }) {
  const [sets, setSets] = useState(null);
  const [chosen, setChosen] = useState(null);
  useEffect(() => { api('/study/sets').then((d) => setSets(d.sets)).catch(() => setSets([])); }, []);
  if (chosen) return <ShareSetDialog set={chosen} conversations={[{ user: peer }]} onClose={onClose} onShared={onShared} />;
  return (
    <ShareSetPicker sets={sets} onPick={setChosen} onClose={onClose} />
  );
}
function ShareSetPicker({ sets, onPick, onClose }) {
  return (
    <Modal title="🧠 Share a quiz" onClose={onClose} className="tool-dialog">
      {!sets ? <p className="otp-sub">Loading…</p> : sets.length === 0 ? <p className="empty-note">No quizzes yet. Make one in Study → Quizzes & flashcards.</p> : (
        <div className="split-list">
          {sets.map((s) => <button key={s._id} className="split-row" onClick={() => onPick(s)}><span>🧠 {s.title}</span><i>›</i></button>)}
        </div>
      )}
    </Modal>
  );
}
