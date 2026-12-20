// Voice message player: play/pause, waveform you can tap to seek, speed button. Styles: styles/chat.css
import { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from './Avatar';
import { fileUrl } from '../api';
import { formatDuration } from '../utils';
import { MicIcon, PauseIcon, PlayIcon } from './Icons';

// Same-looking waveform every time for the same message
function bars(seed, n = 34) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: n }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0;
    const r = (h >>> 16) / 65535;
    const shape = 0.55 + 0.45 * Math.sin((i / n) * Math.PI);
    return Math.max(0.18, Math.min(1, r * shape + 0.12));
  });
}

let current = null; // only one voice message plays at a time

export default function VoicePlayer({ m, sender, mine }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const total = m.media?.duration || 0;
  const wave = useMemo(() => bars(m._id || 'x'), [m._id]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      if (current && current !== a) current.pause();
      current = a;
      a.playbackRate = speed;
      a.play().catch(() => setPlaying(false));
    } else a.pause();
  };

  const seek = (e) => {
    const a = audioRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const len = Number.isFinite(a.duration) ? a.duration : total;
    if (len) a.currentTime = ratio * len;
    setProgress(ratio);
  };

  const cycleSpeed = () => {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  return (
    <div className={`voice ${playing ? 'playing' : ''}`}>
      <audio
        ref={audioRef}
        src={fileUrl(m.audioUrl)}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setProgress(0); setTime(0); }}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          const len = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : total;
          setTime(a.currentTime);
          if (len) setProgress(Math.min(1, a.currentTime / len));
        }}
      />
      <button type="button" className="voice-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play voice message'}>
        {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
      </button>
      <div className="voice-main">
        <div className="voice-wave" onClick={seek} role="slider" aria-label="Seek" aria-valuenow={Math.round(progress * 100)}>
          {wave.map((v, i) => (
            <i key={i} className={i / wave.length < progress ? 'done' : ''} style={{ height: `${v * 100}%` }} />
          ))}
          <span className="voice-knob" style={{ left: `${progress * 100}%` }} />
        </div>
        <div className="voice-info">
          <span>{formatDuration(Math.round(playing || time ? time : total))}</span>
          {playing && <button type="button" className="voice-speed" onClick={cycleSpeed}>{speed}×</button>}
        </div>
      </div>
      <div className="voice-avatar">
        <Avatar user={sender} size={42} />
        <span className={`voice-mic ${mine ? 'mine' : ''}`}><MicIcon size={12} /></span>
      </div>
    </div>
  );
}
