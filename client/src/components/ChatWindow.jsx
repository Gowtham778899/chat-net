import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import Background3D from './Background3D';
import Shapes3D from './Shapes3D';
import Logo3D from './Logo3D';
import MediaPicker from './MediaPicker';
import Sticker from './Sticker';
import { bigEmojiCount } from '../emojis';
import { fileUrl } from '../api';
import { callLabel, dayLabel, lastSeenText, timeOf } from '../utils';
import { ArrowIcon, AttachIcon, BackIcon, CloseIcon, PhoneIcon, SendIcon, SmileIcon, Ticks, VideoIcon } from './Icons';

function Bubble({ m, mine, myId, onImage }) {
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

export default function ChatWindow({ me, peer, messages, loading, online, typing, onSend, onSendImage, onSendGif, onSendSticker, onTyping, onCall, onBack, callBusy }) {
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

  // Refresh "last seen today at …" text every minute
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  useLayoutEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, peer?._id, typing]);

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
        <Background3D points={150} particles={70} scale={0.34} opacity={0.75} />
        <Shapes3D count={5} scale={0.8} />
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
        </div>
      </header>

      <div className="chat-floor" aria-hidden="true"><div className="chat-floor-plane" /></div>
      <div className="messages">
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
              <Bubble m={m} mine={m.from === me._id} myId={me._id} onImage={setViewer} />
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

      <form className="composer" onSubmit={send}>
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
          placeholder={uploading ? 'Sending photo…' : 'Type a message'}
          maxLength={4000}
        />
        <button className="send-btn" disabled={!text.trim()} aria-label="Send"><SendIcon /></button>
      </form>

      {viewer && (
        <div className="viewer" onClick={() => setViewer(null)}>
          <button className="icon-btn light viewer-close" aria-label="Close"><CloseIcon /></button>
          <img src={viewer} alt="" />
        </div>
      )}
    </section>
  );
}
