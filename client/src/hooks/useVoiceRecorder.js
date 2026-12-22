// Records a voice message with the microphone and returns the audio + its length.
import { useCallback, useEffect, useRef, useState } from 'react';

const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
export const MAX_SECONDS = 1800; // 30 minutes: the chat window sends automatically at this length

// Records a voice message with the microphone. Works on https:// or localhost.
export default function useVoiceRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const rec = useRef(null);
  const chunks = useRef([]);
  const stream = useRef(null);
  const started = useRef(0);
  const timer = useRef(null);
  const audioCtx = useRef(null);
  const resolveStop = useRef(null);

  const cleanup = () => {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
    setRecording(false);
    setLevel(0);
  };

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
      throw new Error('Voice messages need a newer browser and an https:// link.');
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    stream.current = s;
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
    const r = new MediaRecorder(s, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
    chunks.current = [];
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.onstop = () => {
      const duration = (Date.now() - started.current) / 1000;
      const blob = new Blob(chunks.current, { type: r.mimeType || mimeType || 'audio/webm' });
      resolveStop.current?.({ blob, duration });
      resolveStop.current = null;
    };
    rec.current = r;
    r.start(250);
    started.current = Date.now();
    setSeconds(0);
    setRecording(true);

    // live mic level for the little animation
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      ctx.createMediaStreamSource(s).connect(an);
      audioCtx.current = ctx;
      const data = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        if (!audioCtx.current) return;
        an.getByteFrequencyData(data);
        setLevel(data.reduce((a, b) => a + b, 0) / data.length / 128);
        requestAnimationFrame(tick);
      };
      tick();
    } catch { /* level meter is optional */ }

    timer.current = setInterval(() => {
      const sec = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(sec);
    }, 250);
  }, []);

  // Stop and get the recording
  const stop = useCallback(
    () =>
      new Promise((resolve) => {
        const r = rec.current;
        if (!r || r.state === 'inactive') return resolve(null);
        resolveStop.current = (res) => {
          cleanup();
          resolve(res);
        };
        r.stop();
      }),
    []
  );

  // Throw the recording away
  const cancel = useCallback(() => {
    resolveStop.current = null;
    const r = rec.current;
    if (r && r.state !== 'inactive') {
      r.onstop = null;
      r.stop();
    }
    cleanup();
  }, []);

  useEffect(() => () => cancel(), [cancel]);

  return { recording, seconds, level, start, stop, cancel };
}
