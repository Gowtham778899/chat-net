// Helpers for the meeting room (MeetRoom.jsx). No React in here.
//   - Who is talking (volume levels)
//   - Live captions (the browser's speech recognition, Chrome / Edge)
//   - Local recording (saves a .webm video on this computer)
//   - Blur background (MediaPipe, loaded only when someone turns it on)
//   - Invite text and join links

// ---------- Invite ----------
export const meetLink = (code, passcode) => `${location.origin}/meet/${code}${passcode ? `?pwd=${passcode}` : ''}`;
export function inviteText({ title, code, passcode, startsAt, host }) {
  const when = startsAt ? `\nWhen: ${new Date(startsAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : '';
  return `${host ? `${host} is inviting you to a` : 'Join my'} Chat Net meeting\n${title}${when}\n\nJoin: ${meetLink(code, passcode)}\nMeeting code: ${code}${passcode ? `\nPasscode: ${passcode}` : ''}`;
}
// Accepts a full link ("…/meet/abc-defg-hij?pwd=123456") or just the code
export function parseJoin(input) {
  const s = String(input || '').trim();
  const m = s.match(/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  const pwd = s.match(/[?&]pwd=(\d{4,8})/);
  return m ? { code: m[1].toLowerCase(), passcode: pwd?.[1] || '' } : null;
}

// ---------- Who is talking ----------
// Gives a 0..1 loudness for each stream, checked a few times a second.
export class LevelMeter {
  constructor() { this.ctx = null; this.nodes = new Map(); }
  watch(id, stream) {
    if (!stream?.getAudioTracks().length) return this.unwatch(id);
    const cur = this.nodes.get(id);
    if (cur?.stream === stream && cur.trackId === stream.getAudioTracks()[0].id) return;
    this.unwatch(id);
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      const src = this.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      const an = this.ctx.createAnalyser(); an.fftSize = 512;
      src.connect(an);
      this.nodes.set(id, { stream, trackId: stream.getAudioTracks()[0].id, src, an, buf: new Uint8Array(an.fftSize) });
    } catch { /* audio not available */ }
  }
  unwatch(id) { const n = this.nodes.get(id); if (n) { try { n.src.disconnect(); } catch { /* ignore */ } this.nodes.delete(id); } }
  levels() {
    const out = {};
    for (const [id, n] of this.nodes) {
      n.an.getByteTimeDomainData(n.buf);
      let sum = 0; for (const v of n.buf) sum += (v - 128) ** 2;
      out[id] = Math.min(1, Math.sqrt(sum / n.buf.length) / 40);
    }
    return out;
  }
  close() { for (const id of [...this.nodes.keys()]) this.unwatch(id); this.ctx?.close().catch(() => {}); }
}

// ---------- Live captions ----------
// Turns MY voice into text with the browser's speech recognition and hands each
// line to onText(text, final). Only Chrome and Edge have this. Returns a stop function.
export const captionsSupported = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);
export function startCaptions(onText, lang = 'en-IN') {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  let stopped = false;
  const rec = new SR();
  rec.continuous = true; rec.interimResults = true; rec.lang = lang;
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) onText(e.results[i][0].transcript, e.results[i].isFinal);
  };
  rec.onend = () => { if (!stopped) { try { rec.start(); } catch { /* already running */ } } }; // it stops after silence: restart
  rec.onerror = (e) => { if (e.error === 'not-allowed') stopped = true; };
  try { rec.start(); } catch { return null; }
  return () => { stopped = true; try { rec.stop(); } catch { /* ignore */ } };
}

// ---------- Local recording ----------
// Draws every video tile on a canvas (like a gallery view), mixes all voices,
// and records that. Nothing is uploaded: stop() downloads the .webm file.
export function startRecording({ getTiles, getStreams, title }) {
  const W = 1280, H = 720;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d');
  const actx = new (window.AudioContext || window.webkitAudioContext)();
  const dest = actx.createMediaStreamDestination();
  const mixed = new Map();
  const mixIn = () => {
    for (const s of getStreams()) {
      const t = s.getAudioTracks()[0];
      if (!t || mixed.has(t.id)) continue;
      try { const src = actx.createMediaStreamSource(new MediaStream([t])); src.connect(dest); mixed.set(t.id, src); } catch { /* ignore */ }
    }
  };
  mixIn();
  let alive = true;
  const draw = () => {
    if (!alive) return;
    mixIn(); // people who joined after recording started
    const tiles = getTiles(); // [{ video, name }]
    g.fillStyle = '#111018'; g.fillRect(0, 0, W, H);
    const n = Math.max(1, tiles.length);
    const cols = Math.ceil(Math.sqrt(n)); const rows = Math.ceil(n / cols);
    const tw = W / cols, th = H / rows;
    tiles.forEach((t, i) => {
      const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
      g.fillStyle = '#1d1c29'; g.fillRect(x + 4, y + 4, tw - 8, th - 8);
      const v = t.video;
      if (v && v.videoWidth && !t.off) {
        const r = Math.min((tw - 8) / v.videoWidth, (th - 8) / v.videoHeight);
        const w = v.videoWidth * r, h = v.videoHeight * r;
        g.drawImage(v, x + (tw - w) / 2, y + (th - h) / 2, w, h);
      } else {
        g.fillStyle = '#5462f5'; g.font = `bold ${Math.round(th / 4)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText((t.name || '?').trim()[0]?.toUpperCase() || '?', x + tw / 2, y + th / 2);
      }
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x + 10, y + th - 38, Math.min(tw - 20, 16 + t.name.length * 9), 26);
      g.fillStyle = '#fff'; g.font = '15px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(t.name, x + 18, y + th - 25);
    });
    setTimeout(draw, 1000 / 15);
  };
  draw();
  const stream = new MediaStream([...canvas.captureStream(15).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t));
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 1_500_000 } : undefined);
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.start(1000);
  return () => new Promise((resolve) => {
    rec.onstop = () => {
      alive = false;
      actx.close().catch(() => {});
      const blob = new Blob(parts, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const name = `${(title || 'Chat Net meeting').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Chat Net meeting'} ${new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16).replace('T', ' ').replace(':', '-')}.webm`; // local date and time
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      resolve(blob.size);
    };
    try { rec.stop(); } catch { resolve(0); }
  });
}

// ---------- Blur background ----------
// Uses Google's MediaPipe person segmentation, downloaded from a CDN the first
// time someone turns blur on. Returns { track, stop } or throws if not possible.
const MP_VERSION = '0.10.14';
let segmenterPromise = null;
async function getSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const mp = await import(/* @vite-ignore */ `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`);
      const files = await mp.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`);
      return mp.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite', delegate: 'GPU' },
        runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
      });
    })().catch((err) => { segmenterPromise = null; throw err; });
  }
  return segmenterPromise;
}
export async function startBlur(cameraTrack) {
  const seg = await getSegmenter();
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
  video.srcObject = new MediaStream([cameraTrack]);
  await video.play();
  const { width = 640, height = 480 } = cameraTrack.getSettings();
  const out = Object.assign(document.createElement('canvas'), { width, height });
  const g = out.getContext('2d');
  const maskCanvas = Object.assign(document.createElement('canvas'), { width, height });
  const mg = maskCanvas.getContext('2d');
  const maskImg = mg.createImageData(width, height);
  const person = Object.assign(document.createElement('canvas'), { width, height }); // the cut-out person
  const pg = person.getContext('2d');
  let alive = true;
  const frame = () => {
    if (!alive) return;
    if (video.readyState >= 2) {
      seg.segmentForVideo(video, performance.now(), (r) => {
        const mask = r.confidenceMasks?.[0]?.getAsFloat32Array();
        if (!mask) return;
        for (let i = 0; i < mask.length; i++) { maskImg.data[i * 4 + 3] = mask[i] * 255; } // alpha = "this pixel is a person"
        mg.putImageData(maskImg, 0, 0);
        // 1) blurred background  2) the person, cut out with the mask, on top
        g.globalCompositeOperation = 'copy'; g.filter = 'blur(14px)'; g.drawImage(video, 0, 0, width, height);
        g.filter = 'none';
        pg.globalCompositeOperation = 'copy'; pg.drawImage(maskCanvas, 0, 0);
        pg.globalCompositeOperation = 'source-in'; pg.drawImage(video, 0, 0, width, height);
        g.globalCompositeOperation = 'source-over'; g.drawImage(person, 0, 0);
      });
    }
    requestAnimationFrame(frame);
  };
  frame();
  const track = out.captureStream(24).getVideoTracks()[0];
  return { track, stop: () => { alive = false; track.stop(); video.srcObject = null; } };
}
