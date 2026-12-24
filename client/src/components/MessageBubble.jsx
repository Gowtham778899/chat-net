// One message in the chat: text, photo, voice, sticker, call, tool, reply quote, reactions and the ⋮ menu.
// Styles: styles/chat.css
import { useRef, useState } from 'react';
import Sticker from './Sticker';
import VoicePlayer from './VoicePlayer';
import { bigEmojiCount } from '../emojis';
import { fileUrl } from '../api';
import { ToolBody } from './Tools';
import { ViewOnceBody } from './ViewOnce';
import { callLabel, nameColor, timeOf } from '../utils';
import { ArrowIcon, ChevronIcon, ForwardIcon, PhoneIcon, StarIcon, Ticks, VideoIcon } from './Icons';

// Highlight search words inside a message
function Highlight({ text, q }) {
  if (!q) return text;
  const parts = [];
  const lower = text.toLowerCase();
  let i = 0;
  for (;;) {
    const j = lower.indexOf(q, i);
    if (j < 0) break;
    if (j > i) parts.push(text.slice(i, j));
    parts.push(<mark key={j}>{text.slice(j, j + q.length)}</mark>);
    i = j + q.length;
  }
  parts.push(text.slice(i));
  return parts;
}

// @mentions in group messages: tap one to open a chat with that person (ChatApp listens for chatnet:user)
function MentionText({ text, q, people }) {
  const names = new Set([...people.values()].map((u) => u.username).filter(Boolean));
  return text.split(/(@[a-z0-9_.]{3,20})/gi).map((part, i) => {
    const name = part.startsWith('@') ? part.slice(1).toLowerCase() : null;
    if (name && (names.has(name) || name === 'everyone' || name === 'all')) {
      return (
        <span key={i} className="mention" role={name === 'everyone' || name === 'all' ? undefined : 'link'}
          onClick={(e) => { e.stopPropagation(); if (names.has(name)) window.dispatchEvent(new CustomEvent('chatnet:user', { detail: name })); }}>{part}</span>
      );
    }
    return <Highlight key={i} text={part} q={q} />;
  });
}

// Long-press (phones) or right-click / hover arrow (computers) opens the message menu
function usePress(onOpen) {
  const t = useRef(null);
  const start = useRef(null);
  const clear = () => { clearTimeout(t.current); t.current = null; };
  return {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return;
      start.current = { x: e.clientX, y: e.clientY };
      const el = e.currentTarget;
      t.current = setTimeout(() => { navigator.vibrate?.(15); onOpen(el); }, 430);
    },
    onPointerMove: (e) => { if (t.current && start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear(); },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (e) => { e.preventDefault(); clear(); onOpen(e.currentTarget); },
  };
}

export function Reactions({ m, myId, onOpen }) {
  if (!m.reactions?.length) return null;
  const counts = new Map();
  m.reactions.forEach((r) => counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1));
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e]) => e);
  const mine = m.reactions.some((r) => r.user === myId);
  return (
    <button type="button" className={`reactions ${mine ? 'mine' : ''}`} onClick={(e) => { e.stopPropagation(); onOpen(m); }} aria-label={`${m.reactions.length} reactions`}>
      {top.map((e) => <span key={e}>{e}</span>)}
      {m.reactions.length > 1 && <small>{m.reactions.length}</small>}
    </button>
  );
}

function Transcript({ t }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="transcript" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => setOpen((v) => !v)}>📝 {open ? 'Hide transcript' : 'Transcript'}{t.summary?.length ? ` · ${t.summary.length} key points` : ''}</button>
      {open && (
        <>
          {t.summary?.length > 0 && <ul>{t.summary.map((x, i) => <li key={i}>{x}</li>)}</ul>}
          <p>{t.text}</p>
        </>
      )}
    </div>
  );
}

export default function Bubble({ m, mine, me, peer, people, sender, showName, onImage, onMenu, onReactions, onQuote, q, flash, tools, translation, onHideTranslation }) {
  const press = usePress((el) => onMenu(m, el));
  const isGroup = !!peer?.isGroup;

  if (m.type === 'system') return <div className="system-pill note">{m.text}</div>;

  if (m.removedByAdmin) {
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className="bubble removed-bubble"><em>🚫 This message was removed by the Chat Net team</em><span className="meta"><span className="time">{timeOf(m.createdAt)}</span></span></div>
      </div>
    );
  }

  if (m.type === 'call') {
    const c = callLabel(m, me._id);
    return (
      <div className={`msg-row ${mine ? 'mine' : ''}`}>
        <div className={`bubble call-bubble ${c.missed ? 'missed' : ''}`}>
          <span className="call-icon">{m.call?.kind === 'video' ? <VideoIcon size={18} /> : <PhoneIcon size={18} />}</span>
          <div>
            <div className="call-title">{c.text}</div>
            <div className="call-sub"><ArrowIcon dir={mine ? 'out' : 'in'} /> {timeOf(m.createdAt)}{c.sub && ` · ${c.sub}`}</div>
          </div>
        </div>
      </div>
    );
  }

  const pending = m.status === 'pending';
  const meta = (
    <span className="meta">
      {m.starred && <span className="star-mark" title="Starred"><StarIcon size={11} filled /></span>}
      {m.expiresAt && <span className="timer-mark" title={`Disappears ${new Date(m.expiresAt).toLocaleString()}`}>⏱️</span>}
      {m.editedAt && !m.deleted && <span className="edited">edited</span>}
      {timeOf(m.createdAt)}
      {mine && !isGroup && <Ticks status={m.status} />}
      {mine && isGroup && pending && <Ticks status="pending" />}
    </span>
  );
  const nameTag = showName && !mine && sender && (
    <div className="sender-name" style={{ color: nameColor(sender._id) }}>{sender.name}</div>
  );
  const menuBtn = !m.deleted && !pending && (
    <button type="button" className="msg-menu-btn" onClick={(e) => { e.stopPropagation(); onMenu(m, e.currentTarget.closest('.msg-wrap')); }} aria-label="Message options"><ChevronIcon size={16} /></button>
  );
  const rowCls = `msg-row ${mine ? 'mine' : ''} ${flash ? 'flash' : ''} ${m.reactions?.length ? 'has-react' : ''} ${!mine && m.mentions?.includes(me?._id) ? 'mentions-me' : ''}`;

  if (m.deleted) {
    return (
      <div className={rowCls} data-mid={m._id}>
        <div className="msg-wrap" {...press}>
          <div className="bubble deleted-bubble">
            {nameTag}
            <em>🚫 {mine ? 'You deleted this message' : 'This message was deleted'}</em>
            {meta}
          </div>
        </div>
      </div>
    );
  }

  const quote = m.replyTo && (
    <button type="button" className="quote" onClick={(e) => { e.stopPropagation(); onQuote(m.replyTo._id); }}>
      <strong style={{ color: m.replyTo.from === me._id ? 'var(--accent-text)' : nameColor(m.replyTo.from) }}>
        {m.replyTo.from === me._id ? 'You' : peer?.isGroup ? peer.members?.find((u) => u._id === m.replyTo.from)?.name || 'Someone' : peer?.name}
      </strong>
      <span>{m.replyTo.text || 'Message'}</span>
    </button>
  );
  const fwd = m.forwarded && <div className="fwd-label"><ForwardIcon size={13} /> Forwarded</div>;
  const reactions = <Reactions m={m} myId={me._id} onOpen={onReactions} />;

  // View-once photos and the chat tools (poll, to-do, expense, live location)
  if (m.viewOnce || ['poll', 'todo', 'expense', 'location', 'file', 'meet'].includes(m.type)) {
    return (
      <div className={rowCls} data-mid={m._id}>
        <div className="msg-wrap" {...press}>
          <div className="bubble tool-bubble">
            {nameTag}{quote}
            {m.viewOnce
              ? <ViewOnceBody m={m} me={me} mine={mine} isGroup={isGroup} onOpen={tools.openOnce} />
              : <ToolBody m={m} me={me} mine={mine} people={people} tools={tools} />}
            {meta}
          </div>
          {menuBtn}
          {reactions}
        </div>
      </div>
    );
  }

  // Stickers and GIFs float without a bubble, like WhatsApp
  if ((m.type === 'sticker' || m.type === 'gif') && !m.replyTo) {
    return (
      <div className={rowCls} data-mid={m._id}>
        <div className="msg-wrap" {...press}>
          {nameTag}{fwd}
          <div className={`media-msg ${m.type}`}>
            {m.type === 'sticker' ? <Sticker id={m.sticker} size={150} /> : (
              <img src={m.imageUrl} alt="GIF" loading="lazy" style={m.media?.width ? { aspectRatio: `${m.media.width} / ${m.media.height}` } : undefined} />
            )}
            {meta}
          </div>
          {menuBtn}
          {reactions}
        </div>
      </div>
    );
  }

  if (m.type === 'audio') {
    return (
      <div className={rowCls} data-mid={m._id}>
        <div className="msg-wrap" {...press}>
          <div className="bubble voice-bubble">
            {nameTag}{fwd}{quote}
            <VoicePlayer m={m} sender={sender || peer} mine={mine} />
            {m.transcript?.text && <Transcript t={m.transcript} />}
            {meta}
          </div>
          {menuBtn}
          {reactions}
        </div>
      </div>
    );
  }

  const big = m.type === 'text' && !m.replyTo && !m.forwarded ? bigEmojiCount(m.text) : 0;
  if (big) {
    return (
      <div className={rowCls} data-mid={m._id}>
        <div className="msg-wrap" {...press}>
          {nameTag}
          <div className={`media-msg big-emoji n${big}`}>
            <span className="big-emoji-text">{m.text}</span>
            {meta}
          </div>
          {menuBtn}
          {reactions}
        </div>
      </div>
    );
  }

  return (
    <div className={rowCls} data-mid={m._id}>
      <div className="msg-wrap" {...press}>
        <div className={`bubble ${m.type === 'image' ? 'image-bubble' : ''}`}>
          {nameTag}{fwd}{quote}
          {m.type === 'image' && <img src={fileUrl(m.imageUrl)} alt="Photo" loading="lazy" onClick={() => onImage(fileUrl(m.imageUrl))} />}
          {m.type === 'sticker' && <Sticker id={m.sticker} size={120} />}
          {m.type === 'gif' && <img src={m.imageUrl} alt="GIF" loading="lazy" />}
          {m.auto && <div className="auto-label">🤖 Auto-reply</div>}
          {m.text && <span className="text">{isGroup && m.mentions?.length ? <MentionText text={m.text} q={q} people={people} /> : <Highlight text={m.text} q={q} />}</span>}
          {translation && (
            <div className="translation">
              <small>🌐 {translation.to}{translation.from && translation.from !== translation.to ? ` · from ${translation.from}` : ''}</small>
              <span>{translation.text}</span>
              <button type="button" onClick={(e) => { e.stopPropagation(); onHideTranslation(m._id); }}>Hide</button>
            </div>
          )}
          {meta}
        </div>
        {/* Bot buttons: tap to send that text (ChatWindow listens), or open a link */}
        {m.buttons?.length > 0 && !m.deleted && (
          <div className="bot-buttons">
            {m.buttons.map((b, i) => (b.url
              ? <a key={i} className="bot-btn" href={b.url} target="_blank" rel="noopener noreferrer nofollow">{b.text} ↗</a>
              : <button key={i} type="button" className="bot-btn" onClick={() => window.dispatchEvent(new CustomEvent('chatnet:bot-button', { detail: b.text }))}>{b.text}</button>))}
          </div>
        )}
        {menuBtn}
        {reactions}
      </div>
    </div>
  );
}
