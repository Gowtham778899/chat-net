// Chat Net logo as a glossy tile that floats gently with a soft shadow (no spinning).
export default function Logo3D({ size = 96 }) {
  return (
    <div className="logo3d-wrap" style={{ width: size, height: size }}>
      <div className="logo3d" style={{ width: size, height: size, borderRadius: size * 0.25 }}>
        <img src="/logo.svg" alt="" />
      </div>
      <div className="logo3d-shadow" />
    </div>
  );
}
