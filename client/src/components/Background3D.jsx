import { useEffect, useRef } from 'react';

/*
  Soft 3D depth background in WhatsApp green (canvas, no libraries).
  - Large green glows drift slowly, like light behind frosted glass.
  - Chat bubbles and small dots float upward at different depths:
    far ones are small, faint and slow; near ones are bigger, brighter and faster.
  - Moving the mouse shifts the layers by different amounts (parallax), which gives the depth.
  Nothing rotates. It fills its parent, so the parent needs `position: relative`.
*/

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);

// Rounded chat bubble with a little tail, centred on (x, y)
function bubblePath(ctx, x, y, w, h, mine) {
  const r = h * 0.42;
  const l = x - w / 2, t = y - h / 2, rt = l + w, b = t + h;
  ctx.beginPath();
  ctx.moveTo(l + r, t);
  ctx.lineTo(rt - r, t);
  ctx.quadraticCurveTo(rt, t, rt, t + r);
  ctx.lineTo(rt, b - r);
  ctx.quadraticCurveTo(rt, b, rt - r, b);
  if (mine) {
    ctx.lineTo(l + r, b);
    ctx.quadraticCurveTo(l, b, l, b - r);
  } else {
    ctx.lineTo(l + r * 0.9, b);
    ctx.lineTo(l - h * 0.18, b + h * 0.12); // tail
    ctx.lineTo(l, b - r * 0.6);
  }
  ctx.lineTo(l, t + r);
  ctx.quadraticCurveTo(l, t, l + r, t);
  ctx.closePath();
}

export default function Background3D({ bubbles = 14, dots = 40, opacity = 1, glow = true }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, raf = 0, t = 0;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

    // z: 0 = far, 1 = near
    const makeBubble = (initial) => ({
      x: Math.random(),
      y: initial ? Math.random() : 1.15,
      z: Math.random(),
      wide: rand(1.6, 3.2),
      mine: Math.random() < 0.5,
      sway: rand(0, TAU),
      lines: 1 + Math.floor(Math.random() * 3),
    });
    const items = Array.from({ length: bubbles }, () => makeBubble(true)).sort((a, b) => a.z - b.z);
    const specks = Array.from({ length: dots }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), s: rand(0.6, 1.8) }));
    const glows = [
      { hue: 'rgba(240, 195, 142,', r: 0.55, px: 0.2, py: 0.25, sx: 0.00021, sy: 0.00017 },
      { hue: 'rgba(240, 195, 142,', r: 0.45, px: 0.8, py: 0.7, sx: 0.00016, sy: 0.00023 },
      { hue: 'rgba(154, 112, 70,', r: 0.6, px: 0.6, py: 0.15, sx: 0.00013, sy: 0.00011 },
    ];

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    };

    const onMove = (e) => {
      mouse.tx = e.clientX / window.innerWidth - 0.5;
      mouse.ty = e.clientY / window.innerHeight - 0.5;
    };

    const draw = () => {
      if (!reduceMotion) t += 16;
      mouse.x += (mouse.tx - mouse.x) * 0.05;
      mouse.y += (mouse.ty - mouse.y) * 0.05;
      const unit = Math.min(w, h);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = opacity;

      // 1. drifting green light
      if (glow) {
        for (const g of glows) {
          const gx = (g.px + Math.sin(t * g.sx) * 0.12 - mouse.x * 0.03) * w;
          const gy = (g.py + Math.cos(t * g.sy) * 0.1 - mouse.y * 0.03) * h;
          const R = Math.max(w, h) * g.r;
          const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, R);
          grad.addColorStop(0, `${g.hue} 0.12)`);
          grad.addColorStop(0.5, `${g.hue} 0.04)`);
          grad.addColorStop(1, `${g.hue} 0)`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }
      }

      // 2. tiny dots (far layer)
      for (const d of specks) {
        if (!reduceMotion) {
          d.y -= 0.00012 + d.z * 0.00025;
          if (d.y < -0.05) d.y = 1.05;
        }
        const px = (d.x - mouse.x * (0.01 + d.z * 0.03)) * w;
        const py = (d.y - mouse.y * (0.01 + d.z * 0.03)) * h;
        ctx.fillStyle = `rgba(241, 170, 155, ${0.08 + d.z * 0.22})`;
        ctx.beginPath();
        ctx.arc(px, py, d.s * (0.6 + d.z), 0, TAU);
        ctx.fill();
      }

      // 3. floating chat bubbles, far to near
      for (let i = 0; i < items.length; i++) {
        const b = items[i];
        if (!reduceMotion) {
          b.y -= 0.00018 + b.z * 0.0005;
          if (b.y < -0.15) Object.assign(b, makeBubble(false), { z: b.z });
        }
        const size = unit * (0.028 + b.z * 0.05);
        const bw = size * b.wide;
        const sway = Math.sin(t * 0.0006 + b.sway) * size * 0.25;
        const px = b.x * w + sway - mouse.x * (10 + b.z * 60);
        const py = b.y * h - mouse.y * (8 + b.z * 45);
        const alpha = 0.05 + b.z * 0.16;

        // soft shadow underneath = depth
        ctx.save();
        ctx.shadowColor = `rgba(0, 0, 0, ${0.15 + b.z * 0.35})`;
        ctx.shadowBlur = 6 + b.z * 22;
        ctx.shadowOffsetY = 3 + b.z * 10;
        bubblePath(ctx, px, py, bw, size, b.mine);
        const fill = ctx.createLinearGradient(px, py - size / 2, px, py + size / 2);
        if (b.mine) {
          fill.addColorStop(0, `rgba(240, 195, 142, ${alpha * 1.6})`);
          fill.addColorStop(1, `rgba(154, 112, 70, ${alpha * 1.6})`);
        } else {
          fill.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
          fill.addColorStop(1, `rgba(255, 255, 255, ${alpha * 0.45})`);
        }
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();

        // glossy top edge
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.9})`;
        ctx.lineWidth = 1;
        bubblePath(ctx, px, py, bw, size, b.mine);
        ctx.stroke();

        // "text" lines inside
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 1.3})`;
        const lh = size / (b.lines + 1);
        for (let k = 0; k < b.lines; k++) {
          const lw = bw * (k === b.lines - 1 ? 0.4 : 0.66);
          const ly = py - size / 2 + lh * (k + 1) - 1;
          ctx.fillRect(px - bw * 0.33, ly, lw, Math.max(1.2, size * 0.07));
        }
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
  }, [bubbles, dots, opacity, glow]);

  return <canvas ref={canvasRef} className="bg3d" aria-hidden="true" />;
}
