// Shared whiteboard inside a meeting. Everyone in the same room can draw;
// strokes are stored as points from 0 to 1, so they look the same on any screen size.
// Server: 'meet:board' in server/src/meet.js. Styles: .mt-board in styles/meet.css
import { useEffect, useRef, useState } from 'react';

const COLORS = ['#1c1b29', '#e5484d', '#ff8a5c', '#f5b301', '#2fa36b', '#3b82f6', '#8b5cf6'];

function drawStroke(g, s, w, h) {
  if (!s.points.length) return;
  g.save();
  g.globalCompositeOperation = s.tool === 'erase' ? 'destination-out' : 'source-over';
  g.strokeStyle = s.color; g.lineWidth = s.size * (s.tool === 'erase' ? 4 : 1) * (w / 1000);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  s.points.forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h)));
  if (s.points.length === 1) g.lineTo(s.points[0][0] * w + 0.1, s.points[0][1] * h);
  g.stroke();
  g.restore();
}

export default function Whiteboard({ socket, canClear, onClose }) {
  const canvas = useRef(null);
  const strokes = useRef([]);
  const drawing = useRef(null);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(4);
  const [tool, setTool] = useState('pen');

  // Redraw everything (after resize, undo or clear)
  const redraw = () => {
    const c = canvas.current; if (!c) return;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    for (const s of strokes.current) drawStroke(g, s, c.width, c.height);
    if (drawing.current) drawStroke(g, drawing.current, c.width, c.height);
  };

  // Keep the canvas sharp at its on-screen size
  useEffect(() => {
    const c = canvas.current;
    const fit = () => { const r = c.getBoundingClientRect(); c.width = Math.round(r.width * devicePixelRatio); c.height = Math.round(r.height * devicePixelRatio); redraw(); };
    const ro = new ResizeObserver(fit); ro.observe(c); fit();
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // What's already drawn, then strokes from others as they come
  useEffect(() => {
    socket.emit('meet:board', { action: 'get' }, (board) => { if (Array.isArray(board)) { strokes.current = board; redraw(); } });
    const on = ({ action, stroke, id }) => {
      if (action === 'stroke') strokes.current.push(stroke);
      if (action === 'clear') strokes.current = [];
      if (action === 'remove') strokes.current = strokes.current.filter((s) => s.id !== id);
      redraw();
    };
    socket.on('meet:board', on);
    return () => socket.off('meet:board', on);
  }, [socket]); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e) => { const r = canvas.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const down = (e) => { canvas.current.setPointerCapture(e.pointerId); drawing.current = { tool, color, size, points: [point(e)] }; redraw(); };
  const move = (e) => { if (!drawing.current) return; drawing.current.points.push(point(e)); redraw(); };
  const up = () => {
    const s = drawing.current; drawing.current = null;
    if (!s) return;
    // Send long strokes in pieces of 2000 points (the server's limit)
    for (let i = 0; i < s.points.length; i += 1999) socket.emit('meet:board', { action: 'stroke', stroke: { ...s, points: s.points.slice(i, i + 2000) } });
  };
  const save = () => {
    const c = canvas.current;
    const out = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    const g = out.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height); g.drawImage(c, 0, 0);
    Object.assign(document.createElement('a'), { href: out.toDataURL('image/png'), download: 'Chat Net whiteboard.png' }).click();
  };

  return (
    <div className="mt-board">
      <div className="mt-board-tools" role="toolbar" aria-label="Whiteboard tools">
        {COLORS.map((c) => (
          <button key={c} className={`mt-swatch ${tool === 'pen' && color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Pen colour ${c}`} onClick={() => { setTool('pen'); setColor(c); }} />
        ))}
        <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Pen size">
          <option value={2}>Thin</option><option value={4}>Medium</option><option value={8}>Thick</option><option value={16}>Marker</option>
        </select>
        <button className={tool === 'erase' ? 'on' : ''} onClick={() => setTool('erase')}>Eraser</button>
        <button onClick={() => socket.emit('meet:board', { action: 'undo' })}>Undo</button>
        {canClear && <button onClick={() => socket.emit('meet:board', { action: 'clear' })}>Clear all</button>}
        <button onClick={save}>Save image</button>
        <button className="mt-board-close" onClick={onClose}>Close board</button>
      </div>
      <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Shared whiteboard: draw with the mouse or your finger" />
    </div>
  );
}
