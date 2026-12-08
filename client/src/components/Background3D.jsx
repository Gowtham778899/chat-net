import { useEffect, useRef } from 'react';

/*
  Animated 3D "network globe" drawn on a <canvas> (no extra libraries).
  - Points sit on a sphere and are linked to their neighbours, like a chat network.
  - Extra particles float around it in 3D space.
  - The globe rotates slowly and leans toward the mouse.
  It fills its parent, so the parent needs `position: relative`.
*/

const TAU = Math.PI * 2;

function spherePoints(n) {
  // Evenly spread points on a sphere (Fibonacci lattice)
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const t = golden * i;
    pts.push({ x: Math.cos(t) * r, y, z: Math.sin(t) * r });
  }
  return pts;
}

function linksFor(pts, maxDist) {
  const links = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[i].x - pts[j].x;
      const dy = pts[i].y - pts[j].y;
      const dz = pts[i].z - pts[j].z;
      if (dx * dx + dy * dy + dz * dz < maxDist * maxDist) links.push([i, j]);
    }
  }
  return links;
}

export default function Background3D({ points = 160, particles = 90, scale = 0.36, offsetX = 0, offsetY = 0, opacity = 1 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const globe = spherePoints(points);
    const links = linksFor(globe, 0.34);
    // signals travelling along random links (like messages being sent)
    const pulses = Array.from({ length: 10 }, () => ({ link: Math.floor(Math.random() * links.length), t: Math.random() }));
    const dust = Array.from({ length: particles }, () => ({
      x: (Math.random() - 0.5) * 4,
      y: (Math.random() - 0.5) * 3,
      z: (Math.random() - 0.5) * 4,
      s: 0.4 + Math.random() * 1.2,
      v: 0.0006 + Math.random() * 0.0014,
    }));

    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let rotY = 0;
    let rotX = 0.35;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };

    const onMove = (e) => {
      mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const project = (p, ry, rx, radius, cx, cy) => {
      // rotate around Y, then X
      const cosY = Math.cos(ry), sinY = Math.sin(ry);
      const cosX = Math.cos(rx), sinX = Math.sin(rx);
      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      const y2 = p.y * cosX - z1 * sinX;
      const z2 = p.y * sinX + z1 * cosX;
      const persp = 2.6 / (2.6 + z2); // simple perspective
      return { x: cx + x1 * radius * persp, y: cy + y2 * radius * persp, z: z2, k: persp };
    };

    const draw = () => {
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
      if (!reduceMotion) rotY += 0.0022;

      const ry = rotY + mouse.x * 0.5;
      const rx = rotX + mouse.y * 0.3;
      // On tall phone screens, show a bigger globe near the top so it isn't hidden behind content
      const portrait = h > w * 1.25;
      const radius = portrait ? w * 0.5 : Math.min(w, h) * scale;
      const cx = w / 2 + (portrait ? 0 : offsetX * w);
      const cy = portrait ? h * 0.2 : h / 2 + offsetY * h;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = opacity;

      // soft glow behind the globe
      const glow = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius * 1.6);
      glow.addColorStop(0, 'rgba(20, 184, 166, 0.20)');
      glow.addColorStop(0.5, 'rgba(13, 148, 136, 0.06)');
      glow.addColorStop(1, 'rgba(13, 148, 136, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // floating particles (parallax: nearer ones move more with the mouse)
      for (const d of dust) {
        if (!reduceMotion) {
          d.y -= d.v;
          if (d.y < -1.6) d.y = 1.6;
        }
        const persp = 2.6 / (2.6 + d.z);
        const px = w / 2 + (d.x + mouse.x * 0.15 * persp) * Math.min(w, h) * 0.45 * persp;
        const py = h / 2 + (d.y + mouse.y * 0.1 * persp) * Math.min(w, h) * 0.45 * persp;
        ctx.fillStyle = `rgba(153, 246, 228, ${0.12 + 0.3 * (persp - 0.6)})`;
        ctx.beginPath();
        ctx.arc(px, py, d.s * persp, 0, TAU);
        ctx.fill();
      }

      const pr = globe.map((p) => project(p, ry, rx, radius, cx, cy));

      // links between neighbouring points (fainter at the back)
      ctx.lineWidth = 0.8;
      for (const [a, b] of links) {
        const pa = pr[a], pb = pr[b];
        const depth = (2 - (pa.z + pb.z) / 2) / 3; // 0.33 back .. 1 front
        ctx.strokeStyle = `rgba(45, 212, 191, ${0.05 + 0.28 * depth * depth})`;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }

      // nodes
      for (const p of pr) {
        const depth = (1 - p.z) / 2; // 0 back .. 1 front
        ctx.fillStyle = `rgba(167, 243, 208, ${0.15 + 0.75 * depth})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.8 + 1.8 * depth * p.k, 0, TAU);
        ctx.fill();
      }

      // message pulses travelling along links
      for (const s of pulses) {
        if (!reduceMotion) s.t += 0.012;
        if (s.t > 1) {
          s.t = 0;
          s.link = Math.floor(Math.random() * links.length);
        }
        const [a, b] = links[s.link] || [0, 0];
        const pa = pr[a], pb = pr[b];
        if (!pa || !pb) continue;
        const x = pa.x + (pb.x - pa.x) * s.t;
        const y = pa.y + (pb.y - pa.y) * s.t;
        const front = (2 - (pa.z + pb.z) / 2) / 3;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 6);
        g.addColorStop(0, `rgba(240, 253, 250, ${0.9 * front})`);
        g.addColorStop(1, 'rgba(45, 212, 191, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, TAU);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (document.visibilityState === 'visible') raf = requestAnimationFrame(draw);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas.parentElement);
    window.addEventListener('pointermove', onMove);
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [points, particles, scale, offsetX, offsetY, opacity]);

  return <canvas ref={canvasRef} className="bg3d" aria-hidden="true" />;
}
