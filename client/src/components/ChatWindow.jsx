import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import Background3D from './Background3D';
import Logo3D from './Logo3D';
import MediaPicker from './MediaPicker';
import Sticker from './Sticker';
import { api } from '../api';
import VoicePlayer from './VoicePlayer';
import AIAgent from './AIAgent';
import ReportDialog from './ReportDialog';
import useVoiceRecorder, { MAX_SECONDS } from '../hooks/useVoiceRecorder';
import { bigEmojiCount } from '../emojis';
import { fileUrl } from '../api';
import { callLabel, dayLabel, formatDuration, lastSeenText, timeOf } from '../utils';
import { ArrowIcon, AttachIcon, BackIcon, CloseIcon, MicIcon, PhoneIcon, SendIcon, SmileIcon, Ticks, TrashIcon, VideoIcon } from './Icons';

function Bubble({ m, mine, myId, onImage, sender }) {
  if (m.removedByAdmin) {
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className="bubble removed-bubble"><em>🚫 This message was removed by the Chat Net team</em><span className="meta"><span className="time">{timeOf(m.createdAt)}</span></span></div>
      </div>
    );
  }
  if (m.type === 'call') {
    const c = callLabel(m, myId);
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className={`bubble call-bubble ${c.missed ? 'missed' : ''}`}>
          <span className="call-icon">{m.call?.kind === 'video' ? <VideoIcon size={18} /> : <PhoneIcon size={18} />}</span>
          <div>
            <div className="call-title">{c.text}</div>
            <div className="call-sub">
              <ArrowIcon dir={mine ? 'out' : 'in'} /> {timeOf(m.createdAt)}{c.sub && ` · ${c.sub}`}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const meta = (
    <span className="meta">
      {timeOf(m.createdAt)}
      {mine && <Ticks status={m.status} />}
    </span>
  );

  // Stickers and GIFs float without a bubble, like WhatsApp
  if (m.type === 'sticker' || m.type === 'gif') {
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className={`media-msg ${m.type}`}>
          {m.type === 'sticker' ? (
            <Sticker id={m.sticker} size={150} />
          ) : (
            <img
              src={m.imageUrl}
              alt="GIF"
              loading="lazy"
              style={m.media?.width ? { aspectRatio: `${m.media.width} / ${m.media.height}` } : undefined}
            />
          )}
          {meta}
        </div>
      </div>
    );
  }

  if (m.type === 'audio') {
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className="bubble voice-bubble">
          <VoicePlayer m={m} sender={sender} mine={mine} />
          {meta}
        </div>
      </div>
    );
  }

  const big = m.type === 'text' ? bigEmojiCount(m.text) : 0;
  if (big) {
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className={`media-msg big-emoji n${big}`}>
          <span className="big-emoji-text">{m.text}</span>
          {meta}
        </div>
      </div>
    );
  }

  return (
    <div className={`msg-row ${mine ? 'mine' : ''}`}>
      <div className={`bubble ${m.type === 'image' ? 'image-bubble' : ''}`}>
        {m.type === 'image' && (
          <img src={fileUrl(m.imageUrl)} alt="Photo" loading="lazy" onClick={() => onImage(fileUrl(m.imageUrl))} />
        )}
        {m.text && <span className="text">{m.text}</span>}
        {meta}
      </div>
    </div>
  );
}

export default function ChatWindow({ me, peer, messages, loading, online, typing, onSend, onSendImage, onSendGif, onSendSticker, onSendVoice, onTyping, onCall, onBack, callBusy, onUserUpdate }) {
  const [text, setText] = useState('');
  const [viewer, setViewer] = useState(null);
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef(null);
  const fileRef = useRef(null);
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
    inputRef.current?.focus();
  }, [peer?._id]);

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
    onSend(t);
    setText('');
    setPicker(false);
    stopTyping();
    inputRef.current?.focus();
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      await onSendImage(file, text.trim());
      setText('');
    } catch (err) {
      alert(err.message);
    } finally {
      setUploading(false);
    }
  };

  if (!peer) {
    return (
      <section className="chat-window empty">
        <Background3D bubbles={11} dots={36} opacity={0.85} />
        <div className="welcome">
          <Logo3D size={88} />
          <h2>Chat Net for Web</h2>
          <p>Send messages, photos, and make voice & video calls.<br />Pick a chat on the left or start a new one.</p>
          <small>🔒 Your calls go directly between browsers.</small>
        </div>
      </section>
    );
  }

  const status = typing ? 'typing…' : online ? 'online' : lastSeenText(peer.lastSeen);

  let lastDay = null;

  return (
    <section className="chat-window">
      {reporting && <ReportDialog user={peer} onClose={() => setReporting(false)} />}
      <header className="chat-header">
        <button className="icon-btn back-btn" onClick={onBack} aria-label="Back to chats"><BackIcon /></button>
        <Avatar user={peer} size={40} />
        <div className="chat-title">
          <strong>{peer.name}</strong>
          <small className={typing ? 'typing' : online ? 'is-online' : ''}>{status}</small>
        </div>
        <div className="header-actions">
          <button className="icon-btn" onClick={() => onCall('video')} disabled={callBusy} aria-label="Video call" title="Video call"><VideoIcon size={22} /></button>
          <button className="icon-btn" onClick={() => onCall('voice')} disabled={callBusy} aria-label="Voice call" title="Voice call"><PhoneIcon size={20} /></button>
          <div className="chat-menu-wrap">
            <button className="icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="More options" title="More"><span className="kebab" aria-hidden="true">⋮</span></button>
            {menuOpen && (
              <>
                <div className="chat-menu-back" onClick={() => setMenuOpen(false)} />
                <div className="chat-menu" role="menu">
                  <button role="menuitem" onClick={toggleBlock}>{blockedByMe ? '✅ Unblock' : '🚫 Block'} {peer.name}</button>
                  <button role="menuitem" className="danger" onClick={() => { setMenuOpen(false); setReporting(true); }}>⚑ Report {peer.name}</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="messages" ref={listRef} onScroll={onListScroll} onLoadCapture={stickOnLoad}>
        {loading && <div className="system-pill">Loading messages…</div>}
        {!loading && messages.length === 0 && (
          <div className="system-pill">Say hi 👋 to {peer.name}. Messages and calls stay between you two.</div>
        )}
        {messages.map((m) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <Fragment key={m._id}>
              {showDay && <div className="day-pill">{day}</div>}
              <Bubble m={m} mine={m.from === me._id} myId={me._id} onImage={setViewer} sender={m.from === me._id ? me : peer} />
            </Fragment>
          );
        })}
        {typing && (
          <div className="msg-row">
            <div className="bubble typing-bubble"><span /><span /><span /></div>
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

      {blockedByMe ? (
        <div className="blocked-bar">You blocked {peer.name}. <button onClick={toggleBlock}>Unblock</button></div>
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
            <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} disabled={uploading} aria-label="Send photo" title="Send photo">
              <AttachIcon />
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickFile} />
            <input
              ref={inputRef}
              className="composer-input"
              value={text}
              onChange={handleChange}
              placeholder={uploading ? 'Sending photo…' : sendingVoice ? 'Sending voice message…' : 'Type a message'}
              maxLength={4000}
            />
            {text.trim() ? (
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

      {viewer && (
        <div className="viewer" onClick={() => setViewer(null)}>
          <button className="icon-btn light viewer-close" aria-label="Close"><CloseIcon /></button>
          <img src={viewer} alt="" />
        </div>
      )}
    </section>
  );
}
