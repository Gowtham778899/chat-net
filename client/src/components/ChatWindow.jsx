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
import { exportChat } from './exportChat';
import Modal from './Modal';
import { PhotoSendDialog, ViewOnceViewer } from './ViewOnce';
import { SmartReplySheet, TranslateSheet, CatchUpSheet } from './AiSheets';
import { ScheduleDialog, ScheduledList } from './ScheduleDialog';
import { PollDialog, TodoDialog, ExpenseDialog, LocationDialog, BalancesSheet } from './Tools';
import { SetPinDialog } from './VibePanels';
import { moodLine, inFocus, whenText } from '../utils';
import AIAgent from './AIAgent';
import ListenTogether from './ListenTogether';
import { DisappearDialog, MuteDialog, WallpaperDialog, disappearLabel, isMuted, muteText } from './ChatSettings';
import { useDarkMode, wallpaperStyle } from '../wallpapers';
import ReportDialog from './ReportDialog';
import useVoiceRecorder, { MAX_SECONDS } from '../hooks/useVoiceRecorder';
import { dayLabel, formatDuration, lastSeenText, memberNames, nameColor, shrinkImage } from '../utils';
import { AttachIcon, CameraIcon, BackIcon, ChevronIcon, CloseIcon, EditIcon, MicIcon, PhoneIcon, ReplyIcon, SearchIcon, SendIcon, SmileIcon, TrashIcon, VideoIcon } from './Icons';

export default function ChatWindow({ me, peer, messages, loading, online, onlineMap = {}, typing, conversations = [], notify = () => {}, tools, onJoinMeet, catchUp, onDismissCatchUp, jumpTo, onSend, onSendImage, onSendGif, onSendSticker, onSendVoice, onTyping, onCall, onBack, callBusy, onUserUpdate, actions, onOpenChat, onGroupUpdate, onLeftGroup,
  onGroupCall, socket, prefs = {}, disappear = 0, defaultWallpaper, onPref, onDefaultWallpaper, onSetDisappear }) {
  const isGroup = !!peer?.isGroup;
  const [xDialog, setXDialog] = useState(null); // 'mute' | 'disappear' | 'wallpaper'
  const [musicKey, setMusicKey] = useState(0);   // bump to open Listen together
  const [mention, setMention] = useState(null);  // { q, start, end, idx } while typing @name in a group
  const dark = useDarkMode();
  const wallpaper = prefs.wallpaper || defaultWallpaper || null;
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
    if (voice.recording && voice.seconds >= MAX_SECONDS) finishVoice();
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
    // "@pri" in a group → suggest members
    if (isGroup) {
      const caret = e.target.selectionStart ?? e.target.value.length;
      const m = /(^|\s)@([a-z0-9_.]{0,20})$/i.exec(e.target.value.slice(0, caret));
      setMention(m ? { q: m[2].toLowerCase(), start: caret - m[2].length - 1, end: caret, idx: 0 } : null);
    }
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      onTyping(true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1800);
  };

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  const mentionList = useMemo(() => {
    if (!mention || !isGroup) return [];
    const q = mention.q;
    const list = (peer.members || []).filter((u) => u._id !== me._id && (!q || u.username?.startsWith(q) || u.name.toLowerCase().split(' ').some((w) => w.startsWith(q))));
    const all = peer.admins?.includes(me._id) && 'everyone'.startsWith(q) ? [{ _id: 'everyone', name: 'Everyone in this group', username: 'everyone' }] : [];
    return [...all, ...list].slice(0, 6);
  }, [mention, isGroup, peer, me._id]);
  const insertMention = (u) => {
    const next = `${text.slice(0, mention.start)}@${u.username} ${text.slice(mention.end)}`;
    const caret = mention.start + u.username.length + 2;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(caret, caret); });
  };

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

  // Tapping a bot's button sends its text (MessageBubble fires the event)
  useEffect(() => {
    const f = (e) => onSend(String(e.detail || '').slice(0, 200));
    window.addEventListener('chatnet:bot-button', f);
    return () => window.removeEventListener('chatnet:bot-button', f);
  }, [onSend]);

  if (!peer) {
    return (
      <section className="chat-window empty">
        <div className="welcome">
          <img className="brand-mark" src="/logo.png" alt="" width="72" height="72" />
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
    : peer.isBot ? 'bot' : typing ? 'typing…' : online ? 'online' : lastSeenText(peer.lastSeen);
  const amAdmin = isGroup && peer.admins?.includes(me._id);
  const cantSend = isGroup && peer.onlyAdminsSend && !amAdmin;
  const replyName = (m) => (m.from === me._id ? 'You' : people.get(m.from)?.name || peer.name);
  const previewOf = (m) => m.text || { image: '📷 Photo', gif: '🎞️ GIF', sticker: '✨ Sticker', audio: '🎤 Voice message' }[m.type] || 'Message';

  const toolsW = {
    ...tools, openOnce: setOnceView,
    download: (m) => downloadFile(`/messages/file/${m.file.key}`, m.file.name).catch((e) => alert(e.message)),
    joinMeet: (code) => onJoinMeet(code),
  };
  const transcribe = async (m) => {
    notify('📝 Making a transcript…');
    try { const d = await api(`/messages/transcribe/${m._id}`, { method: 'POST' }); tools.patch(m._id, { transcript: d.transcript }); notify('📝 Transcript ready — tap “Transcript” under the voice message.'); }
    catch (e) { alert(e.message); }
  };
  const sendDoc = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) return alert('Documents can be up to 25 MB.');
    const form = new FormData(); form.append('file', f); form.append(isGroup ? 'group' : 'to', peer._id);
    if (text.trim()) form.append('caption', text.trim());
    setUploading(true);
    try { const d = await api('/messages/file', { method: 'POST', form }); tools.added(d.message); setText(''); }
    catch (err) { alert(err.message); } finally { setUploading(false); }
  };
  // Attach menu → Meeting: start an instant meeting and post its invite card in this chat
  const startMeeting = async () => {
    try {
      const d = await api('/meet', { method: 'POST', body: { title: `${isGroup ? peer.name : `${me.name.split(' ')[0]} & ${peer.name.split(' ')[0]}`} meeting`, ...(isGroup ? { group: peer._id } : { to: peer._id }) } });
      if (d.message) tools.added(d.message);
      onJoinMeet(d.meeting.code);
    } catch (e) { alert(e.message); }
  };
  const lastMsg = messages[messages.length - 1];
  const canIdeas = !!lastMsg && lastMsg.from !== me._id && lastMsg.type === 'text' && !!lastMsg.text && !lastMsg.deleted && !lastMsg.auto && !lastMsg.removedByAdmin && !blockedByMe && !cantSend;

  let lastDay = null;

  return (
    <section className={`chat-window ${(replyTo || editing) ? 'has-reply' : ''}`}>
      {reporting && <ReportDialog user={peer} onClose={() => setReporting(false)} />}
      {xDialog === 'mute' && <MuteDialog name={peer.name} prefs={prefs} onClose={() => setXDialog(null)} onPick={(v) => { onPref({ mute: v }); setXDialog(null); }} />}
      {xDialog === 'disappear' && <DisappearDialog seconds={disappear} isGroup={isGroup} canChange={!isGroup || !!peer.admins?.includes(me._id)} onPick={onSetDisappear} onClose={() => setXDialog(null)} />}
      {xDialog === 'wallpaper' && (
        <WallpaperDialog chatName={peer.name} current={prefs.wallpaper} defaultWallpaper={defaultWallpaper} onClose={() => setXDialog(null)}
          onSave={async (w, scope) => { if (scope === 'all') { await onDefaultWallpaper(w === 'none' ? null : w, true); } else { await onPref({ wallpaper: w }); } }} />
      )}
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
            <strong>{peer.name}{peer.isBot && <span className="bot-badge">BOT</span>}</strong>
            <small className={typing ? 'typing' : online ? 'is-online' : ''}>{status}</small>
            {!isGroup && inFocus(peer) && <small className="focus-tag">🎯 In focus mode · may reply late</small>}
            {!isGroup && moodLine(peer) && <small className="mood-tag">{moodLine(peer)}</small>}
            {disappear > 0 && <small className="disappear-tag">⏱️ Disappearing messages: {disappearLabel(disappear)}</small>}
          </div>
        </button>
        <div className="header-actions">
          {isGroup && <button className="icon-btn" onClick={() => onGroupCall('video')} disabled={callBusy} aria-label="Group video call" title="Group video call"><VideoIcon size={22} /></button>}
          {isGroup && <button className="icon-btn" onClick={() => onGroupCall('voice')} disabled={callBusy} aria-label="Group voice call" title="Group voice call"><PhoneIcon size={20} /></button>}
          {!isGroup && !peer.isBot && <button className="icon-btn" onClick={() => onCall('video')} disabled={callBusy} aria-label="Video call" title="Video call"><VideoIcon size={22} /></button>}
          {!isGroup && !peer.isBot && <button className="icon-btn" onClick={() => onCall('voice')} disabled={callBusy} aria-label="Voice call" title="Voice call"><PhoneIcon size={20} /></button>}
          <div className="chat-menu-wrap">
            <button className="icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="More options" title="More"><span className="kebab" aria-hidden="true">⋮</span></button>
            {menuOpen && (
              <>
                <div className="chat-menu-back" onClick={() => setMenuOpen(false)} />
                <div className="chat-menu" role="menu">
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setSearch({ q: '', idx: 0 }); }}>🔍 Search</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setMusicKey((k) => k + 1); }}>🎵 Listen together</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); if (isMuted(prefs)) onPref({ mute: 'off' }); else setXDialog('mute'); }}>{isMuted(prefs) ? `🔔 Unmute (${muteText(prefs).toLowerCase()})` : '🔕 Mute notifications'}</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setXDialog('disappear'); }}>⏱️ Disappearing messages{disappear ? ` (${disappearLabel(disappear)})` : ''}</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setXDialog('wallpaper'); }}>🎨 Wallpaper</button>
                  {!prefs.archived && <button role="menuitem" onClick={() => { setMenuOpen(false); onPref({ pinned: !prefs.pinnedAt }); }}>📌 {prefs.pinnedAt ? 'Unpin chat' : 'Pin chat'}</button>}
                  <button role="menuitem" onClick={() => { setMenuOpen(false); onPref({ archived: !prefs.archived }); notify(prefs.archived ? 'Chat unarchived' : '🗂️ Chat archived. Find it under “Archived” at the top of your chats.'); }}>🗂️ {prefs.archived ? 'Unarchive chat' : 'Archive chat'}</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDialog('catchup'); }}>✨ Catch me up</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDialog('scheduled'); }}>⏰ Scheduled messages{schedCount ? ` (${schedCount})` : ''}</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDialog('balances'); }}>💸 Who owes whom</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); exportChat(peer, isGroup).catch((e) => alert(e.message)); }}>🖨️ Export chat (PDF)</button>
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
      {socket && <ListenTogether key={peer._id} socket={socket} chat={peer} notify={notify} openKey={musicKey} />}
      <div className={`messages ${wallpaper && wallpaper !== 'none' ? 'has-wall' : ''}`} style={wallpaperStyle(wallpaper, dark)} ref={listRef} onScroll={onListScroll} onLoadCapture={stickOnLoad}>
        {loading && <div className="system-pill">Loading messages…</div>}
        {/* Security note at the top of every chat (styles: chat.css, .secure-note).
            Keep the wording honest: messages are encrypted on the way (HTTPS),
            not end-to-end, because the server stores them. */}
        {!loading && (
          <div className="secure-note">
            <span aria-hidden="true">🔒</span> Messages are encrypted in transit.
          </div>
        )}
        {!loading && messages.length === 0 && (peer.isBot ? (
          <div className="bot-start">
            <div className="bot-start-card">
              <Avatar user={peer} size={64} />
              <b>{peer.name} <span className="bot-badge">BOT</span></b>
              <small>@{peer.username}</small>
              {peer.about && <p>{peer.about}</p>}
              <button className="btn-primary" onClick={() => onSend('/start')}>Start</button>
              <small className="bot-start-note">Bots are made by Chat Net users, not by Chat Net. Don’t share passwords or OTPs with bots.</small>
            </div>
          </div>
        ) : (
          <div className="system-pill">{isGroup ? `Say hi 👋 to everyone in ${peer.name}.` : `Say hi 👋 to ${peer.name}.`}</div>
        ))}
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
        {mention && mentionList.length > 0 && (
          <div className="mention-pop" role="listbox" aria-label="Mention someone">
            {mentionList.map((u, i) => (
              <button type="button" key={u._id} role="option" aria-selected={i === mention.idx} className={i === mention.idx ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); insertMention(u); }}>
                {u._id === 'everyone' ? <span className="arch-ic">👥</span> : <Avatar user={u} size={30} />}
                <span><b>{u.name}</b> <small>@{u.username}</small></span>
              </button>
            ))}
          </div>
        )}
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
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); docRef.current?.click(); }}>📄 Document</button>
                    <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); startMeeting(); }}>📹 Meeting</button>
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
              onKeyDown={(e) => {
                if (mention && mentionList.length) {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setMention({ ...mention, idx: (mention.idx + (e.key === 'ArrowDown' ? 1 : mentionList.length - 1)) % mentionList.length }); return; }
                  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insertMention(mentionList[mention.idx] || mentionList[0]); return; }
                  if (e.key === 'Escape') { setMention(null); return; }
                }
                if (e.key === 'Escape') { if (editing) cancelEdit(); else setReplyTo(null); }
              }}
              onBlur={() => setTimeout(() => setMention(null), 150)}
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
