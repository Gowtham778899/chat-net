// Floating 3D shapes made with CSS 3D transforms (no images or libraries).
// Place inside a parent with `position: relative`.

const SHAPES = [
  { type: 'cube', x: 8, y: 18, size: 54, dur: 18, delay: 0 },
  { type: 'ring', x: 84, y: 14, size: 80, dur: 22, delay: -4 },
  { type: 'cube', x: 88, y: 72, size: 40, dur: 15, delay: -7 },
  { type: 'ring', x: 12, y: 78, size: 64, dur: 20, delay: -10 },
  { type: 'pyramid', x: 72, y: 44, size: 46, dur: 17, delay: -3 },
  { type: 'cube', x: 30, y: 88, size: 30, dur: 13, delay: -6 },
  { type: 'pyramid', x: 22, y: 46, size: 34, dur: 19, delay: -12 },
];

function Cube({ size }) {
  const half = size / 2;
  const faces = ['rotateY(0deg)', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(-90deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];
  return (
    <div className="s3d-cube" style={{ width: size, height: size }}>
      {faces.map((t, i) => (
        <span key={i} style={{ transform: `${t} translateZ(${half}px)` }} />
      ))}
    </div>
  );
}

function Pyramid({ size }) {
  const tilt = 30;
  return (
    <div className="s3d-pyramid" style={{ width: size, height: size }}>
      {[0, 90, 180, 270].map((r) => (
        <span key={r} style={{ transform: `rotateY(${r}deg) translateZ(${size / 2}px) rotateX(${tilt}deg)` }} />
      ))}
    </div>
  );
}

function Ring({ size }) {
  return (
    <div className="s3d-ring" style={{ width: size, height: size }}>
      <span />
      <span />
    </div>
  );
}

export default function Shapes3D({ count = SHAPES.length, scale = 1, className = '' }) {
  return (
    <div className={`shapes3d ${className}`} aria-hidden="true">
      {SHAPES.slice(0, count).map((s, i) => {
        const size = Math.round(s.size * scale);
        return (
          <div
            key={i}
            className="s3d-float"
            style={{ left: `${s.x}%`, top: `${s.y}%`, animationDuration: `${s.dur / 2}s`, animationDelay: `${s.delay}s` }}
          >
            <div className="s3d-spin" style={{ animationDuration: `${s.dur}s`, animationDelay: `${s.delay}s` }}>
              {s.type === 'cube' && <Cube size={size} />}
              {s.type === 'ring' && <Ring size={size} />}
              {s.type === 'pyramid' && <Pyramid size={size} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
