// Emoji / GIF / sticker picker that opens above the composer. Styles: styles/chat-attachments.css
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { EMOJI_CATEGORIES, addRecentEmoji, getRecentEmojis } from '../emojis';
import { STICKERS } from '../stickers';
import Sticker from './Sticker';
import { SearchIcon } from './Icons';

function EmojiTab({ onEmoji }) {
  const [recent, setRecent] = useState(getRecentEmojis);
  const [active, setActive] = useState(recent.length ? 'recent' : EMOJI_CATEGORIES[0].id);
  const bodyRef = useRef(null);
  const sections = [
    ...(recent.length ? [{ id: 'recent', icon: '🕘', name: 'Recent', emojis: recent }] : []),
    ...EMOJI_CATEGORIES,
  ];

  const jump = (id) => {
    setActive(id);
    bodyRef.current?.querySelector(`[data-cat="${id}"]`)?.scrollIntoView({ block: 'start' });
  };

  const onScroll = () => {
    const body = bodyRef.current;
    if (!body) return;
    let current = sections[0]?.id;
    body.querySelectorAll('[data-cat]').forEach((el) => {
      if (el.offsetTop - body.offsetTop <= body.scrollTop + 8) current = el.dataset.cat;
    });
    setActive(current);
  };

  const pick = (e) => {
    onEmoji(e);
    addRecentEmoji(e);
    setRecent(getRecentEmojis());
  };

  return (
    <>
      <div className="emoji-cats">
        {sections.map((c) => (
          <button key={c.id} type="button" className={active === c.id ? 'active' : ''} onClick={() => jump(c.id)} title={c.name}>
            {c.icon}
          </button>
        ))}
      </div>
      <div className="picker-body" ref={bodyRef} onScroll={onScroll}>
        {sections.map((c) => (
          <div key={c.id} data-cat={c.id}>
            <div className="picker-title">{c.name}</div>
            <div className="emoji-grid">
              {c.emojis.map((e, i) => (
                <button
                  key={e + i}
                  type="button"
                  // keep the typing cursor in the message box, so Enter sends
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => pick(e)}
                  aria-label={e}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function GifTab({ onGif }) {
  const [q, setQ] = useState('');
  const [gifs, setGifs] = useState([]);
  const [state, setState] = useState('loading'); // loading | ok | error | setup
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let alive = true;
    setState('loading');
    const t = setTimeout(() => {
      api(`/gifs?q=${encodeURIComponent(q)}`)
        .then((d) => {
          if (!alive) return;
          setGifs(d.gifs);
          setState('ok');
        })
        .catch((err) => {
          if (!alive) return;
          setMsg(err.message);
          setState(err.status === 503 ? 'setup' : 'error');
        });
    }, q ? 350 : 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  // split into 2 columns for a masonry look
  const cols = [[], []];
  const heights = [0, 0];
  gifs.forEach((g) => {
    const c = heights[0] <= heights[1] ? 0 : 1;
    cols[c].push(g);
    heights[c] += g.height / g.width;
  });

  return (
    <>
      <div className="picker-search">
        <SearchIcon size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIFs" autoFocus />
      </div>
      <div className="picker-body">
        {state === 'loading' && <p className="picker-note">Loading GIFs…</p>}
        {state === 'setup' && (
          <p className="picker-note">
            GIFs aren't switched on yet.
            <br />
            <small>Add a free GIPHY_API_KEY to the server settings (see README).</small>
          </p>
        )}
        {state === 'error' && <p className="picker-note">{msg}</p>}
        {state === 'ok' && gifs.length === 0 && <p className="picker-note">No GIFs found.</p>}
        {state === 'ok' && (
          <div className="gif-grid">
            {cols.map((col, i) => (
              <div key={i} className="gif-col">
                {col.map((g) => (
                  <button key={g.id} type="button" className="gif-item" onClick={() => onGif(g)} title={g.title}>
                    <img src={g.preview} alt={g.title} loading="lazy" style={{ aspectRatio: `${g.width} / ${g.height}` }} />
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        {state === 'ok' && <div className="giphy-credit">Powered by GIPHY</div>}
      </div>
    </>
  );
}

function StickerTab({ onSticker }) {
  return (
    <div className="picker-body">
      <div className="picker-title">Chat Net stickers</div>
      <div className="sticker-grid">
        {STICKERS.map((s) => (
          <button key={s.id} type="button" className="sticker-pick" onClick={() => onSticker(s.id)} title={s.label}>
            <Sticker id={s.id} size={84} animate={false} />
          </button>
        ))}
      </div>
    </div>
  );
}

export default function MediaPicker({ onEmoji, onGif, onSticker, onClose }) {
  const [tab, setTab] = useState('emoji');
  const ref = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target) && !e.target.closest('.picker-toggle')) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [onClose]);

  return (
    <div className="media-picker" ref={ref}>
      <div className="picker-tabs">
        {[
          ['emoji', '😊 Emoji'],
          ['gif', 'GIF'],
          ['sticker', '✨ Stickers'],
        ].map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'emoji' && <EmojiTab onEmoji={onEmoji} />}
      {tab === 'gif' && <GifTab onGif={onGif} />}
      {tab === 'sticker' && <StickerTab onSticker={onSticker} />}
    </div>
  );
}
