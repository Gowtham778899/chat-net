// Listen together: a shared YouTube player for this chat (server: server/src/music.js).
// Anyone can add songs; play / pause / seek / skip happen for everyone who joined.
// Uses YouTube's own embedded player (shown at its minimum size while you listen).
// Styles: styles/extras.css (.lt-*)
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';

let ytPromise = null;
function loadYT() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytPromise) {
    ytPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => { ytPromise = null; reject(new Error('Couldn’t load YouTube. Check your connection.')); };
      document.head.appendChild(s);
    });
  }
  return ytPromise;
}
const clock = (s) => (Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const looksLikeLink = (t) => /youtu\.?be|^[A-Za-z0-9_-]{11}$/.test(t.trim());

export default function ListenTogether({ socket, chat, notify, openKey }) {
  const [state, setState] = useState(null);       // from the server (null = nothing playing)
  const [joined, setJoined] = useState(false);
  const [open, setOpen] = useState(false);        // expanded panel
  const [input, setInput] = useState('');
  const [results, setResults] = useState(null);   // search results, or { needKey: true }
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);              // current time, for the progress line
  const [duration, setDuration] = useState(0);
  const durRef = useRef(0);
  const recv = useRef(0);                         // when the state arrived (for the expected position)
  const stateRef = useRef(null);
  stateRef.current = state;
  const host = useRef(null);
  const player = useRef(null);
  const ready = useRef(false);
  const loadedId = useRef(null);                  // the song the player has loaded
  const lastSelf = useRef(0);                     // last time *we* moved the player (not the user)
  const inputRef = useRef(null);
  const chatId = chat._id;

  const expected = () => {
    const s = stateRef.current;
    if (!s) return 0;
    return s.position + (s.playing ? (Date.now() - recv.current) / 1000 : 0);
  };
  const emit = useCallback((ev, data) => new Promise((resolve) => socket ? socket.emit(ev, { chat: chatId, ...data }, (r) => resolve(r || {})) : resolve({ error: 'Not connected' })), [socket, chatId]);

  // ---------- State from the server ----------
  useEffect(() => {
    if (!socket) return undefined;
    setState(null); setJoined(false); setOpen(false); setResults(null);
    socket.emit('music:get', { chat: chatId }, (r) => { if (r?.state !== undefined) { recv.current = Date.now(); setState(r.state); } });
    const onState = ({ chat: c, state: s }) => { if (c === chatId) { recv.current = Date.now(); setState(s); } };
    socket.on('music:state', onState);
    return () => { socket.off('music:state', onState); socket.emit('music:listen', { chat: chatId, on: false }); };
  }, [socket, chatId]);

  // Menu → "Listen together" opens the panel ready to add a song
  useEffect(() => { if (openKey) { setOpen(true); setTimeout(() => inputRef.current?.focus(), 50); } }, [openKey]);

  // ---------- The YouTube player (only while joined) ----------
  const destroy = () => { try { player.current?.destroy(); } catch { /* gone */ } player.current = null; ready.current = false; loadedId.current = null; if (host.current) host.current.innerHTML = ''; };
  useEffect(() => {
    if (!joined || !state?.videoId) { destroy(); return undefined; }
    let alive = true;
    if (player.current && ready.current) {
      if (loadedId.current !== state.videoId) { loadedId.current = state.videoId; lastSelf.current = Date.now(); player.current.loadVideoById({ videoId: state.videoId, startSeconds: expected() }); setDuration(0); durRef.current = 0; }
      return undefined;
    }
    loadYT().then((YT) => {
      if (!alive || player.current || !host.current) return;
      const el = document.createElement('div');
      host.current.appendChild(el);
      loadedId.current = state.videoId;
      player.current = new YT.Player(el, {
        width: '100%', height: '100%', videoId: state.videoId,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1, start: Math.floor(expected()) },
        events: {
          onReady: () => { ready.current = true; lastSelf.current = Date.now(); if (stateRef.current?.playing) player.current.playVideo(); else player.current.pauseVideo(); },
          onStateChange: (e) => {
            const s = stateRef.current;
            if (!s) return;
            const d = player.current?.getDuration?.() || 0;
            if (d > 0 && Math.abs(d - durRef.current) > 0.5) { durRef.current = d; setDuration(d); emit('music:duration', { videoId: s.videoId, duration: d }); }
            if (e.data === 0) emit('music:ended', { videoId: s.videoId });
            // Someone pressed pause / play on YouTube's own player: do it for everyone
            if (Date.now() - lastSelf.current > 1500) {
              if (e.data === 2 && s.playing) emit('music:control', { action: 'pause' });
              if (e.data === 1 && !s.playing) emit('music:control', { action: 'resume', position: player.current.getCurrentTime() });
            }
          },
          onError: () => { notify('This video can’t be played here. Skipping…'); emit('music:control', { action: 'next' }); },
        },
      });
    }).catch((e) => { notify(e.message); setJoined(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, state?.videoId]);
  useEffect(() => () => destroy(), []);

  // Keep everyone in step (every 1.5 s)
  useEffect(() => {
    const t = setInterval(() => {
      const s = stateRef.current;
      setNow(expected());
      if (!s || !player.current || !ready.current) return;
      const p = player.current;
      const d = p.getDuration?.() || 0;
      if (d > 0 && Math.abs(d - durRef.current) > 0.5) { durRef.current = d; setDuration(d); emit('music:duration', { videoId: s.videoId, duration: d }); }
      const want = expected();
      const cur = p.getCurrentTime?.() || 0;
      const ps = p.getPlayerState?.();
      if (s.playing) {
        if (ps !== 1 && ps !== 3 && ps !== 0) { lastSelf.current = Date.now(); p.playVideo(); }
        if (Math.abs(cur - want) > 2.5 && ps !== 3) { lastSelf.current = Date.now(); p.seekTo(want, true); }
      } else {
        if (ps === 1) { lastSelf.current = Date.now(); p.pauseVideo(); }
        if (Math.abs(cur - want) > 1.5) { lastSelf.current = Date.now(); p.seekTo(want, true); }
      }
    }, 1500);
    return () => clearInterval(t);
  }, []);

  const join = async (on) => {
    setJoined(on);
    if (on) setOpen(true);
    await emit('music:listen', { on });
  };
  const control = async (action, extra = {}) => { const r = await emit('music:control', { action, ...extra }); if (r.error) notify(r.error); };

  const add = async (url) => {
    setBusy(true);
    const r = await emit('music:add', { url });
    setBusy(false);
    if (r.error) return notify(r.error);
    setInput(''); setResults(null);
    if (!joined) join(true);
    if (r.queued) notify('🎵 Added to the queue');
  };
  const submit = async (e) => {
    e.preventDefault();
    const t = input.trim();
    if (!t) return;
    if (looksLikeLink(t)) return add(t);
    setBusy(true);
    try { setResults(await api(`/chats/music/search?q=${encodeURIComponent(t)}`)); }
    catch (err) { notify(err.message); }
    finally { setBusy(false); }
  };

  if (!state && !open) return null;
  const listening = state?.listeners?.length || 0;

  return (
    <div className={`lt ${open ? 'open' : ''}`}>
      {state ? (
        <div className="lt-bar">
          <span className={`lt-eq ${state.playing ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /></span>
          <button className="lt-title" onClick={() => setOpen((v) => !v)} title={open ? 'Hide' : 'Show the queue'}>
            <b>{state.title}</b>
            <small>{state.lastAction || `Added by ${state.by?.name?.split(' ')[0] || 'someone'}`}{listening ? ` · 👂 ${listening} listening` : ''}</small>
          </button>
          <button className="lt-ic" onClick={() => control(state.playing ? 'pause' : 'resume')} aria-label={state.playing ? 'Pause for everyone' : 'Play for everyone'} title={state.playing ? 'Pause for everyone' : 'Play for everyone'}>{state.playing ? '⏸' : '▶'}</button>
          <button className="lt-ic" onClick={() => control('next')} aria-label="Skip" title={state.queue.length ? 'Next song' : 'Skip (ends the queue)'}>⏭</button>
          <button className={`lt-join ${joined ? 'on' : ''}`} onClick={() => join(!joined)}>{joined ? 'Leave' : '🎧 Join'}</button>
        </div>
      ) : (
        <div className="lt-bar empty"><b>🎵 Listen together</b><small>Play YouTube songs for everyone in this chat</small><button className="lt-ic" onClick={() => setOpen(false)} aria-label="Close">✕</button></div>
      )}
      {/* The player stays visible the whole time you listen (YouTube's rule for embedded players) */}
      {joined && state && (
        <div className="lt-player-wrap">
          <div className="lt-player" ref={host} />
          <div className="lt-progress">
            <span>{clock(now)}</span>
            <input type="range" min="0" max={Math.max(1, Math.floor(duration))} value={Math.min(Math.floor(now), Math.floor(duration || 0))} disabled={!duration}
              onChange={(e) => control('seek', { position: Number(e.target.value) })} aria-label="Jump to" />
            <span>{clock(duration)}</span>
          </div>
        </div>
      )}
      {open && (
        <div className="lt-panel">
          {!joined && state && <p className="lt-hint">Tap <b>🎧 Join</b> to hear it here, in step with everyone else.</p>}
          {state?.queue?.length > 0 && (
            <div className="lt-queue">
              <small>Up next</small>
              {state.queue.map((q, i) => (
                <div key={`${q.videoId}-${i}`} className="lt-q">
                  <span>{i + 1}.</span><div><b>{q.title}</b><small>{q.channel} · added by {q.by?.name?.split(' ')[0]}</small></div>
                  <button className="lt-ic small" onClick={() => control('remove', { index: i })} aria-label="Remove from queue">✕</button>
                </div>
              ))}
            </div>
          )}
          <form className="lt-add" onSubmit={submit}>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} placeholder={state ? 'Add a song: paste a YouTube link or search' : 'Paste a YouTube link or search a song'} />
            <button className="btn-primary small" disabled={busy || !input.trim()}>{busy ? '…' : looksLikeLink(input) ? 'Add' : 'Search'}</button>
          </form>
          {results?.needKey && (
            <p className="lt-hint">Search isn’t switched on yet. <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(input)}`} target="_blank" rel="noreferrer">Find it on YouTube ↗</a>, copy the link and paste it here.</p>
          )}
          {results?.results?.length > 0 && (
            <div className="lt-results">
              {results.results.map((r) => (
                <button key={r.videoId} className="lt-r" onClick={() => add(r.videoId)} disabled={busy}>
                  {r.thumb && <img src={r.thumb} alt="" loading="lazy" />}<div><b>{r.title}</b><small>{r.channel}</small></div><span>＋</span>
                </button>
              ))}
            </div>
          )}
          {results && !results.needKey && !results.results?.length && <p className="lt-hint">No songs found.</p>}
          {state && <button className="lt-stop" onClick={() => { if (confirm('Stop the music and clear the queue for everyone?')) control('stop'); }}>⏹ Stop for everyone</button>}
        </div>
      )}
    </div>
  );
}
