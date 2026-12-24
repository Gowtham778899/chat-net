// Chat wallpapers: presets and how to draw them (light and dark mode).
// Saved per chat (or as the default for all chats) through /api/chats/prefs (server: routes/chats.js).
// Ids must match /^[a-z0-9-]{2,24}$/ on the server; own photos are 'photo:<key>'.
import { useEffect, useState } from 'react';
import { fileUrl } from './api';

const svg = (body, stroke) => `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160' fill='none' stroke='${stroke}' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`
)}")`;
// Little chat doodles: speech bubble, heart, star, note, smile, plane
const DOODLES = `<path d='M18 20h30a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H30l-8 7v-7h-4a6 6 0 0 1-6-6V26a6 6 0 0 1 6-6z'/>
<path d='M104 30c-4-6-14-4-14 4 0 7 14 14 14 14s14-7 14-14c0-8-10-10-14-4z'/>
<path d='M40 98l4 9 10 1-7.5 7 2 10-8.5-5-8.5 5 2-10-7.5-7 10-1z'/>
<path d='M118 92v26a5 5 0 1 1-4-5V96l14-4v20a5 5 0 1 1-4-5V94'/>
<circle cx='86' cy='136' r='11'/><path d='M81 139c2.5 3 7.5 3 10 0M82 133h.01M90 133h.01'/>
<path d='M138 58l-22 8 9 4 4 9z'/><path d='M125 70l4-4'/>`;
const DOTS = `<circle cx='20' cy='20' r='2' fill='STROKE' stroke='none'/><circle cx='100' cy='60' r='2' fill='STROKE' stroke='none'/><circle cx='60' cy='120' r='2' fill='STROKE' stroke='none'/><circle cx='140' cy='140' r='2' fill='STROKE' stroke='none'/>`;

export const WALLPAPERS = [
  { id: 'none', name: 'Default' },
  { id: 'doodles', name: 'Doodles', light: { bg: '#efedf8', pattern: (s) => svg(DOODLES, s), stroke: 'rgba(84,98,245,.16)' }, dark: { bg: '#141320', pattern: (s) => svg(DOODLES, s), stroke: 'rgba(154,166,255,.12)' } },
  { id: 'dots', name: 'Dots', light: { bg: '#f4f2fb', pattern: (s) => svg(DOTS.replaceAll('STROKE', s), s), stroke: 'rgba(28,27,41,.18)' }, dark: { bg: '#15141f', pattern: (s) => svg(DOTS.replaceAll('STROKE', s), s), stroke: 'rgba(255,255,255,.14)' } },
  { id: 'lilac', name: 'Lilac', light: '#e6e0fb', dark: '#25213d' },
  { id: 'mint', name: 'Mint', light: '#dcf3e7', dark: '#16302a' },
  { id: 'peach', name: 'Peach', light: '#fde4d8', dark: '#3a2620' },
  { id: 'sky', name: 'Sky', light: '#d9ecff', dark: '#172a40' },
  { id: 'rose', name: 'Rose', light: '#fbdfe8', dark: '#3a1f2b' },
  { id: 'sand', name: 'Sand', light: '#f2eadb', dark: '#2e281d' },
  { id: 'sunset', name: 'Sunset', light: 'linear-gradient(160deg,#ffd6a5,#ffadad 55%,#c3aed6)', dark: 'linear-gradient(160deg,#4a2f24,#4a2330 55%,#2f2745)' },
  { id: 'ocean', name: 'Ocean', light: 'linear-gradient(160deg,#a1c4fd,#c2e9fb)', dark: 'linear-gradient(160deg,#16243f,#13323c)' },
  { id: 'aurora', name: 'Aurora', light: 'linear-gradient(160deg,#a8edea,#fed6e3)', dark: 'linear-gradient(160deg,#123a39,#3b2232)' },
  { id: 'candy', name: 'Candy', light: 'linear-gradient(160deg,#fbc2eb,#a6c1ee)', dark: 'linear-gradient(160deg,#3d2340,#22304a)' },
  { id: 'dusk', name: 'Dusk', light: 'linear-gradient(160deg,#4b5bd6,#8b5cf6)', dark: 'linear-gradient(160deg,#1d2357,#35205e)' },
  { id: 'night', name: 'Night', light: '#1c1b29', dark: '#0d0c14' },
];

const isDark = () => document.documentElement.dataset.mode === 'dark';

// CSS for the message area. Returns {} for the default look.
export function wallpaperStyle(id, dark = isDark()) {
  if (!id || id === 'none') return {};
  if (id.startsWith('photo:')) {
    const url = fileUrl(`/api/media/photo/${id.slice(6)}`);
    return { background: `${dark ? 'linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.5)),' : ''}url("${url}") center / cover no-repeat` };
  }
  const w = WALLPAPERS.find((x) => x.id === id);
  if (!w || !w.light) return {};
  const v = dark ? w.dark : w.light;
  if (typeof v === 'string') return { background: v };
  return { background: `${v.pattern(v.stroke)} 0 0 / 160px 160px repeat, ${v.bg}` };
}

// Dark wallpapers need light text for the date pills / notices
export const darkWallpaper = (id, dark = isDark()) => dark || ['night', 'dusk'].includes(id) || String(id || '').startsWith('photo:');

// Re-draw when the light / dark switch changes <html data-mode>
export function useDarkMode() {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(isDark()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}
