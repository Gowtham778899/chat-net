// The Chat Net logo as a slowly turning 3D cube.
export default function Logo3D({ size = 96 }) {
  const half = size / 2;
  const faces = ['rotateY(0deg)', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(-90deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];
  return (
    <div className="logo3d-wrap" style={{ width: size, height: size }}>
      <div className="logo3d" style={{ width: size, height: size }}>
        {faces.map((t, i) => (
          <img key={i} src="/logo.svg" alt="" style={{ transform: `${t} translateZ(${half}px)` }} />
        ))}
      </div>
      <div className="logo3d-shadow" />
    </div>
  );
}
