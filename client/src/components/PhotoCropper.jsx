// Drag and zoom a photo inside a circle before saving it as a profile or group picture.
// Styles: styles/chat-attachments.css
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './Icons';

// Pick a photo, drag to position, zoom, and save a 512×512 square (shown as a circle).
export default function PhotoCropper({ file, onCancel, onSave }) {
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const drag = useRef(null);
  const SIZE = 280; // on-screen crop circle

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!img) return null;
  const base = SIZE / Math.min(img.width, img.height); // "cover" scale
  const scale = base * zoom;
  const w = img.width * scale, h = img.height * scale;
  const clamp = (p) => ({ x: Math.min((w - SIZE) / 2, Math.max(-(w - SIZE) / 2, p.x)), y: Math.min((h - SIZE) / 2, Math.max(-(h - SIZE) / 2, p.y)) });
  const cur = clamp(pos);

  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX - cur.x, y: e.clientY - cur.y }; };
  const move = (e) => { if (drag.current) setPos({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); };
  const up = () => { drag.current = null; };

  const save = async () => {
    setBusy(true);
    const out = 512, k = out / SIZE;
    const c = document.createElement('canvas');
    c.width = out; c.height = out;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1d1e22';   // background behind transparent parts of the photo ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, (SIZE / 2 - w / 2 + cur.x) * k, (SIZE / 2 - h / 2 + cur.y) * k, w * k, h * k);
    c.toBlob((blob) => onSave(blob).finally(() => setBusy(false)), 'image/jpeg', 0.86);
  };

  return createPortal(
    <div className="modal-back" onClick={onCancel}>
      <div className="modal-card cropper" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-x" onClick={onCancel} aria-label="Close"><CloseIcon /></button>
        <h2 className="modal-title">Profile photo</h2>
        <p className="otp-sub">Drag to move · slide to zoom</p>
        <div className="crop-area" style={{ width: SIZE, height: SIZE }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <img src={img.src} alt="" draggable="false" style={{ width: w, height: h, transform: `translate(${cur.x}px, ${cur.y}px)` }} />
          <div className="crop-mask" />
        </div>
        <input className="crop-zoom" type="range" min="1" max="3" step="0.01" value={zoom} onChange={(e) => setZoom(+e.target.value)} aria-label="Zoom" />
        <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save photo'}</button>
      </div>
    </div>,
    document.body
  );
}
