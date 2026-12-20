// Draws one sticker (emoji + word on a tilted card). Styles: styles/chat.css
import { stickerById } from '../stickers';

export default function Sticker({ id, size = 150, animate = true }) {
  const s = stickerById(id);
  if (!s) return <div className="sticker missing" style={{ width: size, height: size }}>🧩</div>;
  return (
    <div
      className={`sticker ${animate ? 'animate' : ''}`}
      style={{ width: size, height: size, '--from': s.from, '--to': s.to, fontSize: size }}
      title={s.label}
    >
      <div className="sticker-badge">
        <span className="sticker-emoji">{s.emoji}</span>
        <span className="sticker-label">{s.label}</span>
      </div>
    </div>
  );
}
