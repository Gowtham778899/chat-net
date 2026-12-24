// =====================================================================
// The meeting room (Zoom-style). Opened from the Meet tab, a meeting card in
// a chat, or a link like chatnet.co.in/meet/abc-defg-hij?pwd=123456
//
// Steps:  loading -> prejoin (camera preview, passcode) -> waiting room -> in the meeting -> ended
//
// Pieces:
//   useMesh.js      video connections (everyone to everyone in the same room)
//   MeetPanels.jsx  People, Chat, Polls, Breakout rooms, Host settings
//   Whiteboard.jsx  shared drawing board
//   meetTools.js    who is talking, captions, recording, blur, invite text
// Server: server/src/meet.js (live room) and server/src/routes/meet.js (create / list)
// Styles: styles/meet.css
// =====================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api';
import { chime } from '../../utils';
import Avatar from '../Avatar';
import useMesh from './useMesh';
import Whiteboard from './Whiteboard';
import { PeoplePanel, ChatPanel, PollsPanel, BreakoutPanel, SettingsPanel, EmailInviteForm } from './MeetPanels';
import { LevelMeter, captionsSupported, startCaptions, startRecording, startBlur, inviteText, meetLink } from './meetTools';

// ---------- Icons (stroke icons, inherit the text colour) ----------
const I = (d) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ic = {
  mic: I(<><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4" /></>),
  micOff: I(<><path d="M3 3l18 18M9 9v1a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.7-1.3M5 10a7 7 0 0 0 11.9 5M19 10a7 7 0 0 1-.6 2.8M12 17v4" /></>),
  cam: I(<><rect x="2" y="6" width="14" height="12" rx="3" /><path d="M16 10l6-3v10l-6-3z" /></>),
  camOff: I(<><path d="M3 3l18 18M16 16H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h1M10 6h3a3 3 0 0 1 3 3v3l6-3v10" /></>),
  share: I(<><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M9 10l3-3 3 3M12 7v6" /></>),
  people: I(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6 6 0 0 0-3-5.2" /></>),
  chat: I(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />),
  hand: I(<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5.5a1.5 1.5 0 0 1 3 0V13M8 13V9.5a1.5 1.5 0 0 0-3 0V15a7 7 0 0 0 14 0v-3.5a1.5 1.5 0 0 0-3 0" />),
  smile: I(<><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></>),
  board: I(<><path d="M3 4h18v12H3zM8 20l4-4 4 4" /><path d="M7 12l3-3 2 2 4-4" /></>),
  poll: I(<path d="M5 20V10M12 20V4M19 20v-7" />),
  rooms: I(<><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>),
  cc: I(<><rect x="2" y="5" width="20" height="14" rx="3" /><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" /></>),
  rec: I(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" fill="currentColor" /></>),
  blur: I(<><circle cx="12" cy="9" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /><path d="M2 4h2M20 4h2M2 12h1M21 12h1" strokeDasharray="1 3" /></>),
  gear: I(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  link: I(<><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>),
  grid: I(<><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></>),
  speaker: I(<><rect x="3" y="3" width="18" height="13" rx="2" /><rect x="5" y="18" width="4" height="3" rx="1" /><rect x="10" y="18" width="4" height="3" rx="1" /><rect x="15" y="18" width="4" height="3" rx="1" /></>),
  pin: I(<path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z" />),
};
const REACTIONS = ['👍', '👏', '❤️', '😂', '😮', '🎉'];
const ENDED_TEXT = {
  ended: 'The host ended this meeting.', cancelled: 'This meeting was cancelled.', empty: 'Everyone left the meeting.',
  removed: 'The host removed you from this meeting.', denied: 'The host didn’t let you in.', left: 'You left the meeting.',
};
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };

// ---------- One video tile ----------
function Tile({ p, stream, me, speaking, big, pinned, onPin, reactions }) {
  const ref = useRef(null);
  const hasVideo = !!stream?.getVideoTracks().some((t) => t.readyState === 'live');
  const show = hasVideo && (p.cam || p.screen);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream || null; }, [stream]);
  return (
    <div className={`mt-tile ${big ? 'big' : ''} ${speaking ? 'speaking' : ''} ${p.screen ? 'screen' : ''}`} data-name={me ? `${p.name} (you)` : p.name} data-off={show ? '' : '1'}>
      {/* Always muted: everyone's sound plays from <RemoteAudio> below, which never moves */}
      <video ref={ref} autoPlay playsInline muted className={me && !p.screen ? 'mirror' : ''} style={{ visibility: show ? 'visible' : 'hidden' }} />
      {!show && <div className="mt-tile-av"><Avatar user={{ _id: p.userId, name: p.name, avatarColor: p.avatarColor, avatarUrl: p.avatarUrl }} size={big ? 110 : 64} /></div>}
      <div className="mt-tile-name">
        <span className={p.mic ? '' : 'off'}>{p.mic ? ic.mic : ic.micOff}</span>
        {p.hand && <span aria-label="Hand raised">✋</span>}
        {me ? 'You' : p.name}{p.role === 'host' ? ' · Host' : p.role === 'cohost' ? ' · Co-host' : ''}{p.screen ? ' · sharing' : ''}
      </div>
      {onPin && <button className={`mt-pin ${pinned ? 'on' : ''}`} aria-label={pinned ? 'Unpin' : `Pin ${p.name}`} onClick={onPin}>{ic.pin}</button>}
      {reactions?.map((r) => <span key={r.id} className="mt-float" aria-hidden="true">{r.emoji}</span>)}
    </div>
  );
}

// ---------- Other people's sound ----------
// One hidden <audio> per person, outside the tile layout, so it keeps playing when
// tiles move (speaker view, pin, screen share). If the browser blocks sound until
// a tap, onBlocked() shows a "Tap to turn on sound" button.
function RemoteAudio({ stream, onBlocked }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream || null;
    const play = () => el.play?.().catch((e) => { if (e?.name === 'NotAllowedError') onBlocked(); });
    play();
    stream?.addEventListener?.('addtrack', play);
    return () => stream?.removeEventListener?.('addtrack', play);
  }, [stream, onBlocked]);
  return <audio ref={ref} autoPlay playsInline className="mt-audio" />;
}

// ======================================================================
// start: { voice: true } starts with the camera off and the mic on (group voice call); { auto: true } joins straight away
export default function MeetRoom({ code, me: user, socket, conversations = [], onClose, start = null }) {
  const [phase, setPhase] = useState('loading');   // loading | prejoin | joining | waiting | in | ended | error
  const [info, setInfo] = useState(null);          // meeting details from the server
  const [error, setError] = useState('');
  const [endText, setEndText] = useState('');
  const [passcode, setPasscode] = useState(() => new URLSearchParams(location.search).get('pwd') || '');

  // My media
  const [micTrack, setMicTrack] = useState(null);
  const [camTrack, setCamTrack] = useState(null);
  const [micOn, setMicOn] = useState(false);
  const [mediaReady, setMediaReady] = useState(false); // camera / mic question answered
  const [camOn, setCamOn] = useState(true);
  const [screenTrack, setScreenTrack] = useState(null);
  const [blur, setBlur] = useState(null);           // { track, stop } while blur is on
  const [blurBusy, setBlurBusy] = useState(false);

  // Room
  const [state, setState] = useState(null);         // everything from 'meet:state'
  const [chat, setChat] = useState([]);
  const [unread, setUnread] = useState(0);
  const [panel, setPanel] = useState(null);         // people | chat | polls | rooms | settings | null
  const [view, setView] = useState('gallery');      // gallery | speaker
  const [pinned, setPinned] = useState(null);
  const [boardOpen, setBoardOpen] = useState(false);
  const [levels, setLevels] = useState({});
  const [soundBlocked, setSoundBlocked] = useState(false); // browser wants a tap before playing sound
  const onSoundBlocked = useCallback(() => setSoundBlocked(true), []);
  const [active, setActive] = useState(null);       // who talked last
  const [floats, setFloats] = useState([]);         // reactions flying up
  const [captions, setCaptions] = useState({});     // sid -> { name, text, at }
  const [ccHidden, setCcHidden] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [showReact, setShowReact] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showLeave, setShowLeave] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [recStop, setRecStop] = useState(null);     // stop function while recording
  const [now, setNow] = useState(Date.now());
  const meter = useRef(null);

  const toast = useCallback((text) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-3), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  // ---------- 1. Load the meeting, start the camera preview ----------
  useEffect(() => {
    let alive = true;
    api(`/meet/${code}`).then((d) => { if (alive) { setInfo(d.meeting); setPhase(d.meeting.ended ? 'error' : 'prejoin'); if (d.meeting.ended) setError('This meeting has ended.'); } })
      .catch((e) => { if (alive) { setError(e.message); setPhase('error'); } });
    (async () => {
      let stream = null;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } }); }
      catch { try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { stream = null; } }
      if (!alive) { stream?.getTracks().forEach((t) => t.stop()); return; }
      const a = stream?.getAudioTracks()[0] || null; const v = stream?.getVideoTracks()[0] || null;
      const call = !!start; // group calls start with the mic on
      if (a) a.enabled = call;
      setMicTrack(a); setCamTrack(v); setCamOn(!!v && !start?.voice); setMicOn(call && !!a);
      setMediaReady(true);
    })();
    return () => { alive = false; };
  }, [code]);

  // While the meeting is open, the chat app behind it can't be clicked or tabbed to
  useEffect(() => {
    const root = document.getElementById('root');
    if (root) root.inert = true;
    return () => { if (root) root.inert = false; };
  }, []);

  // Stop every track when the room closes
  const tracksRef = useRef({});
  tracksRef.current = { micTrack, camTrack, screenTrack, blur };
  useEffect(() => () => {
    const t = tracksRef.current;
    [t.micTrack, t.camTrack, t.screenTrack].forEach((x) => x?.stop());
    t.blur?.stop();
    meter.current?.close();
  }, []);

  // ---------- 2. Join ----------
  // Group calls (start.auto) join as soon as the camera / mic question is answered
  const autoJoined = useRef(false);
  useEffect(() => {
    if (start?.auto && phase === 'prejoin' && mediaReady && !autoJoined.current) { autoJoined.current = true; join(); }
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const join = () => {
    setError(''); setPhase('joining');
    socket.emit('meet:join', { code, passcode }, (r) => {
      if (r?.error) { setError(r.error); setPhase(r.needPasscode ? 'prejoin' : 'error'); return; }
      if (r?.waiting) setPhase('waiting');
    });
  };

  // ---------- 3. Room events ----------
  useEffect(() => {
    const onAdmitted = (d) => { setChat(d.chat || []); setPhase('in'); };
    const onState = (s) => setState(s);
    const onChat = (m) => { setChat((c) => [...c.slice(-199), m]); setUnread((u) => u + 1); };
    const onReact = ({ sid, emoji }) => {
      const id = Math.random().toString(36).slice(2);
      setFloats((f) => [...f, { id, sid, emoji }]);
      setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 2600);
    };
    const onCaption = ({ sid, name, text, final }) => setCaptions((c) => ({ ...c, [sid]: { name, text, at: Date.now(), final } }));
    const onNotice = ({ text }) => toast(text);
    const onKnock = ({ name }) => { toast(`${name} is in the waiting room.`); chime(); };
    const onEnded = ({ reason }) => { setEndText(ENDED_TEXT[reason] || ENDED_TEXT.ended); setPhase('ended'); };
    const onRemoved = () => { setEndText(ENDED_TEXT.removed); setPhase('ended'); };
    const onDenied = () => { setEndText(ENDED_TEXT.denied); setPhase('ended'); };
    const h = { 'meet:admitted': onAdmitted, 'meet:state': onState, 'meet:chat': onChat, 'meet:react': onReact, 'meet:caption': onCaption, 'meet:notice': onNotice, 'meet:knock': onKnock, 'meet:ended': onEnded, 'meet:removed': onRemoved, 'meet:denied': onDenied };
    Object.entries(h).forEach(([e, f]) => socket.on(e, f));
    return () => Object.entries(h).forEach(([e, f]) => socket.off(e, f));
  }, [socket, toast]);

  // Leave the room on the server when this closes (tab close is handled by the server)
  useEffect(() => () => socket.emit('meet:leave'), [socket]);
  // If the connection drops and comes back, join again
  useEffect(() => {
    const re = () => { if (phase === 'in' || phase === 'waiting') socket.emit('meet:join', { code, passcode }, () => {}); };
    socket.on('connect', re);
    return () => socket.off('connect', re);
  }, [socket, phase, code, passcode]);

  useEffect(() => { if (panel === 'chat') setUnread(0); }, [panel, chat.length]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // ---------- 4. Who am I, who is in my room ----------
  const meP = state?.people.find((p) => p.sid === state.me) || null;
  const amManager = meP?.role === 'host' || meP?.role === 'cohost';
  const myGroup = meP?.breakout || null;
  const inMyRoom = useMemo(() => (state?.people || []).filter((p) => (p.breakout || null) === myGroup), [state, myGroup]);
  const others = inMyRoom.filter((p) => p.sid !== meP?.sid);

  // What I send: screen, else (blurred) camera when the camera is on
  const videoOut = screenTrack || (camOn ? blur?.track || camTrack : null);
  const { streams, remoteLevels } = useMesh({ socket, meSid: phase === 'in' ? state?.me : null, peersInMyRoom: others.map((p) => p.sid), audioTrack: micTrack, videoTrack: videoOut });
  const localStream = useMemo(() => new MediaStream([micTrack, videoOut].filter(Boolean)), [micTrack, videoOut]);

  // Tell the room when my mic / camera changes
  useEffect(() => { if (micTrack) micTrack.enabled = micOn; }, [micTrack, micOn]);
  // Camera off = track paused, so the camera light goes off too (voice calls start like this)
  useEffect(() => { if (camTrack) camTrack.enabled = camOn; }, [camTrack, camOn]);
  useEffect(() => { if (phase === 'in') socket.emit('meet:media', { mic: micOn && !!micTrack, cam: !!videoOut && !screenTrack ? camOn : false }); }, [phase, micOn, camOn, videoOut, screenTrack, micTrack, socket]);

  // ---------- 5. Who is talking ----------
  // My level from my own mic; everyone else's from the connection stats.
  useEffect(() => {
    if (phase !== 'in') return undefined;
    meter.current = meter.current || new LevelMeter();
    let busy = false;
    const t = setInterval(async () => {
      if (busy) return; busy = true;
      try {
        const m = meter.current;
        if (state?.me && micTrack) m.watch(state.me, localStream);
        const remote = await remoteLevels();
        for (const k of Object.keys(remote)) remote[k] = Math.min(1, remote[k] * 2); // stats are quieter than the mic meter
        const lv = { ...m.levels(), ...remote };
        if (!micOn && state?.me) lv[state.me] = 0;
        setLevels(lv);
        const loud = Object.entries(lv).filter(([, v]) => v > 0.12).sort((a, b) => b[1] - a[1])[0];
        if (loud) setActive(loud[0]);
      } finally { busy = false; }
    }, 400);
    return () => clearInterval(t);
  }, [phase, remoteLevels, localStream, micTrack, micOn, state?.me]);

  // ---------- 6. Captions: when the host turns them on, my browser captions my own voice ----------
  const captionsOk = captionsSupported();
  useEffect(() => {
    if (phase !== 'in' || !state?.captions || !micOn || !captionsOk) return undefined;
    const stop = startCaptions((text, final) => socket.emit('meet:caption', { text, final }));
    return () => stop?.();
  }, [phase, state?.captions, micOn, captionsOk, socket]);
  // Caption lines fade after 6 seconds
  const liveCaptions = Object.entries(captions).filter(([, c]) => now - c.at < 6000);

  // ---------- 7. Host forced actions ----------
  const stopShare = useCallback(() => {
    setScreenTrack((t) => { t?.stop(); return null; });
    socket.emit('meet:screen', { on: false });
  }, [socket]);
  useEffect(() => {
    const onForce = ({ action, by, note }) => {
      if (action === 'mute') { setMicOn(false); toast(note || `${by} muted you.`); }
      if (action === 'stopVideo') { setCamOn(false); toast(`${by} stopped your video.`); }
      if (action === 'stopShare') { stopShare(); toast(`${by} stopped your screen share.`); }
      if (action === 'askUnmute' && confirm(`${by} is asking you to unmute. Unmute now?`)) setMicOn(true);
    };
    socket.on('meet:force', onForce);
    return () => socket.off('meet:force', onForce);
  }, [socket, toast, stopShare]);

  // ---------- 8. Buttons ----------
  const toggleMic = () => { if (!micTrack) return toast('No microphone found. Check your browser’s permission.'); setMicOn((v) => !v); };
  const toggleCam = () => { if (!camTrack) return toast('No camera found. Check your browser’s permission.'); setCamOn((v) => !v); };
  const shareOk = !!navigator.mediaDevices?.getDisplayMedia;
  const toggleShare = async () => {
    if (screenTrack) return stopShare();
    if (!shareOk) return toast('Screen sharing works on computers (Chrome, Edge, Firefox).');
    let s;
    try { s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false }); } catch { return; }
    const t = s.getVideoTracks()[0];
    socket.emit('meet:screen', { on: true }, (r) => {
      if (r?.error) { t.stop(); toast(r.error); return; }
      t.onended = stopShare; // the browser's own "Stop sharing" button
      setScreenTrack(t);
    });
  };
  const toggleBlur = async () => {
    if (blur) { blur.stop(); setBlur(null); return; }
    if (!camTrack) return toast('Turn on a camera first.');
    setBlurBusy(true);
    try { setBlur(await startBlur(camTrack)); toast('Background blur is on.'); }
    catch { toast('Blur isn’t available on this device or browser.'); }
    finally { setBlurBusy(false); }
  };
  const toggleRecord = async () => {
    if (recStop) { const size = await recStop(); setRecStop(null); socket.emit('meet:recording', { on: false }); toast(size ? 'Recording saved to your Downloads.' : 'Recording stopped.'); return; }
    if (!window.MediaRecorder) return toast('This browser can’t record.');
    const stop = startRecording({
      title: state?.title,
      getTiles: () => [...document.querySelectorAll('.mt-stage .mt-tile, .mt-strip .mt-tile')].map((el) => ({ video: el.querySelector('video'), name: el.dataset.name || '', off: el.dataset.off === '1' })),
      getStreams: () => [localStream, ...Object.values(streams)],
    });
    setRecStop(() => stop);
    socket.emit('meet:recording', { on: true });
    toast('Recording on this computer. Everyone sees a recording sign.');
  };
  const react = (emoji) => { socket.emit('meet:react', { emoji }); setShowReact(false); };
  const hand = () => socket.emit('meet:hand', { up: !meP?.hand });
  const leave = (endAll) => {
    if (endAll) socket.emit('meet:host', { action: 'end' });
    socket.emit('meet:leave');
    recStop?.();
    setEndText(ENDED_TEXT.left); setPhase('ended');
  };
  const copyInvite = async () => {
    const text = inviteText({ title: state?.title || info?.title, code, passcode: state?.passcode || info?.passcode || (passcode || null), startsAt: info?.startsAt, host: user.name });
    try { await navigator.clipboard.writeText(text); toast('Invite copied. Paste it anywhere.'); } catch { prompt('Copy this invite:', text); }
  };
  const sendInvite = async (c) => {
    try { await api(`/meet/${code}/invite`, { method: 'POST', body: c.user.isGroup ? { group: c.user._id } : { to: c.user._id } }); toast(`Invite sent to ${c.user.name}.`); }
    catch (e) { toast(e.message); }
  };

  // ---------- 9. Layout: what goes big ----------
  const peerStream = (p) => (p.sid === meP?.sid ? localStream : streams[p.sid]);
  const sharer = inMyRoom.find((p) => p.screen);
  const focus = sharer || (view === 'speaker' || pinned ? inMyRoom.find((p) => p.sid === pinned) || inMyRoom.find((p) => p.sid === active && p.sid !== meP?.sid) || others[0] || meP : null);
  const tile = (p, big) => (
    <Tile key={p.sid} p={p} stream={peerStream(p)} me={p.sid === meP?.sid} big={big}
      speaking={(levels[p.sid] || 0) > 0.12 && p.mic} pinned={pinned === p.sid}
      onPin={inMyRoom.length > 1 ? () => setPinned(pinned === p.sid ? null : p.sid) : null}
      reactions={floats.filter((f) => f.sid === p.sid)} />
  );
  const breakoutName = myGroup && state?.breakouts.rooms.find((r) => r.id === myGroup)?.name;
  const hands = state?.people.filter((p) => p.hand).length || 0;
  const recording = state?.people.some((p) => p.recording);

  // ---------- Screens before / after the meeting ----------
  let body;
  if (phase === 'loading') body = <div className="mt-center"><p>Loading meeting…</p></div>;
  else if (phase === 'error' || phase === 'ended') {
    body = (
      <div className="mt-center">
        <div className="mt-card">
          <h2>{phase === 'ended' ? endText : 'Can’t join'}</h2>
          {phase === 'error' && <p>{error}</p>}
          <button className="btn-primary" onClick={onClose}>Back to Chat Net</button>
        </div>
      </div>
    );
  } else if (phase === 'prejoin' || phase === 'joining' || phase === 'waiting') {
    body = (
      <div className="mt-center">
        <div className="mt-prejoin">
          <div className="mt-preview">
            <Tile p={{ sid: 'me', name: user.name, userId: user._id, avatarColor: user.avatarColor, avatarUrl: user.avatarUrl, cam: camOn && !!camTrack, mic: micOn }} stream={localStream} me big />
            <div className="mt-preview-btns">
              <button className={`mt-btn ${micOn ? '' : 'off'}`} onClick={toggleMic} aria-label={micOn ? 'Mute' : 'Unmute'} aria-pressed={micOn}>{micOn ? ic.mic : ic.micOff}</button>
              <button className={`mt-btn ${camOn && camTrack ? '' : 'off'}`} onClick={toggleCam} aria-label={camOn ? 'Turn camera off' : 'Turn camera on'} aria-pressed={camOn}>{camOn && camTrack ? ic.cam : ic.camOff}</button>
            </div>
          </div>
          <div className="mt-join-box">
            <h2>{info?.title}</h2>
            <p className="mt-muted">Hosted by {info?.host?.name} · Code {code}</p>
            {phase === 'waiting' ? (
              <div className="mt-waiting"><span className="mt-spinner" aria-hidden="true" /><p><strong>Please wait.</strong> The host will let you in soon.</p></div>
            ) : (
              <>
                {info?.hasPasscode && !info?.passcode && (
                  <label className="mt-field"><span>Passcode</span>
                    <input value={passcode} onChange={(e) => setPasscode(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" placeholder="6 digits" autoFocus />
                  </label>
                )}
                {error && <p className="mt-error" role="alert">{error}</p>}
                <button className="btn-primary" disabled={phase === 'joining' || (info?.hasPasscode && !info?.passcode && passcode.length < 4)} onClick={join}>{phase === 'joining' ? 'Joining…' : info?.isHost ? 'Start meeting' : 'Join meeting'}</button>
              </>
            )}
            <button className="link-btn" onClick={() => { socket.emit('meet:leave'); onClose(); }}>Cancel</button>
          </div>
        </div>
      </div>
    );
  } else {
    // ---------- In the meeting ----------
    const sidePanels = { people: 'People', chat: 'Chat', polls: 'Polls', rooms: 'Breakout rooms', settings: 'Host settings' };
    body = (
      <div className={`mt-room ${panel ? 'with-side' : ''}`}>
        <header className="mt-top">
          <strong className="mt-title">{state?.title}</strong>
          <span className="mt-muted">{mmss(now - (state?.startedAt || now))}</span>
          {state?.locked && <span className="mt-chip" title="Meeting locked">🔒 Locked</span>}
          {recording && <span className="mt-chip rec">● REC</span>}
          {breakoutName && <span className="mt-chip">{breakoutName}</span>}
          <span className="mt-top-gap" />
          <button className="mt-top-btn" onClick={() => { setView(view === 'gallery' ? 'speaker' : 'gallery'); setPinned(null); }} aria-label={view === 'gallery' ? 'Speaker view' : 'Gallery view'}>{view === 'gallery' ? ic.speaker : ic.grid}<span>{view === 'gallery' ? 'Speaker' : 'Gallery'}</span></button>
          <button className="mt-top-btn" onClick={() => setShowInvite(true)}>{ic.link}<span>Invite</span></button>
        </header>

        {breakoutName && <div className="mt-banner">You’re in {breakoutName}. <button className="link-btn" onClick={() => { socket.emit('meet:help'); toast('The host was told you need help.'); }}>Ask for help</button></div>}

        {/* Everyone's sound (see RemoteAudio) */}
        {others.map((p) => streams[p.sid] && <RemoteAudio key={p.sid} stream={streams[p.sid]} onBlocked={onSoundBlocked} />)}
        {soundBlocked && (
          <button className="mt-sound-btn" onClick={() => {
            document.querySelectorAll('audio.mt-audio').forEach((a) => a.play().catch(() => {}));
            setSoundBlocked(false);
          }}>🔊 Tap to turn on sound</button>
        )}
        <main className="mt-main">
          {boardOpen ? (
            <>
              <div className="mt-stage"><Whiteboard socket={socket} canClear={amManager} onClose={() => setBoardOpen(false)} /></div>
              <div className="mt-strip">{inMyRoom.map((p) => tile(p, false))}</div>
            </>
          ) : focus ? (
            <>
              <div className="mt-stage">{tile(focus, true)}</div>
              {inMyRoom.length > 1 && <div className="mt-strip">{inMyRoom.filter((p) => p.sid !== focus.sid).map((p) => tile(p, false))}</div>}
            </>
          ) : (
            <div className={`mt-grid n${Math.min(inMyRoom.length, 12)}`}>{inMyRoom.map((p) => tile(p, false))}</div>
          )}
          {!ccHidden && liveCaptions.length > 0 && (
            <div className="mt-captions" aria-live="polite">
              {liveCaptions.slice(-3).map(([sid, c]) => <p key={sid}><b>{sid === state?.me ? 'You' : c.name}:</b> {c.text}</p>)}
            </div>
          )}
        </main>

        {panel && (
          <aside className="mt-side" aria-label={sidePanels[panel]}>
            <div className="mt-side-head"><strong>{sidePanels[panel]}</strong><button className="mt-small" onClick={() => setPanel(null)} aria-label="Close panel">✕</button></div>
            {panel === 'people' && <PeoplePanel socket={socket} state={state} me={meP} toast={toast} />}
            {panel === 'chat' && <ChatPanel socket={socket} state={state} me={meP} chat={chat.filter((c) => c.to || c.group === (myGroup || 'main'))} />}
            {panel === 'polls' && <PollsPanel socket={socket} state={state} me={meP} toast={toast} />}
            {panel === 'rooms' && amManager && <BreakoutPanel socket={socket} state={state} me={meP} toast={toast} />}
            {panel === 'settings' && amManager && <SettingsPanel socket={socket} state={state} me={meP} toast={toast} captionsOk={captionsOk} />}
          </aside>
        )}

        <footer className="mt-bar" role="toolbar" aria-label="Meeting controls">
          <button className={`mt-tool ${micOn ? '' : 'off'}`} onClick={toggleMic} aria-pressed={micOn}>{micOn ? ic.mic : ic.micOff}<span>{micOn ? 'Mute' : 'Unmute'}</span></button>
          <button className={`mt-tool ${camOn && camTrack ? '' : 'off'}`} onClick={toggleCam} aria-pressed={camOn}>{camOn && camTrack ? ic.cam : ic.camOff}<span>{camOn ? 'Stop video' : 'Start video'}</span></button>
          <button className={`mt-tool ${screenTrack ? 'on' : ''}`} onClick={toggleShare} disabled={!shareOk} title={shareOk ? '' : 'Screen sharing works on computers'}>{ic.share}<span>{screenTrack ? 'Stop share' : 'Share'}</span></button>
          <button className={`mt-tool ${panel === 'people' ? 'on' : ''}`} onClick={() => setPanel(panel === 'people' ? null : 'people')}>{ic.people}<span>People {state?.people.length}</span>{(amManager && state?.waitingCount > 0) || hands > 0 ? <i className="mt-badge">{amManager && state?.waitingCount ? state.waitingCount : hands}</i> : null}</button>
          <button className={`mt-tool ${panel === 'chat' ? 'on' : ''}`} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}>{ic.chat}<span>Chat</span>{unread > 0 && panel !== 'chat' && <i className="mt-badge">{unread > 9 ? '9+' : unread}</i>}</button>
          <span className="mt-pop-wrap">
            <button className={`mt-tool ${showReact ? 'on' : ''}`} onClick={() => setShowReact((v) => !v)}>{ic.smile}<span>React</span></button>
            {showReact && <div className="mt-pop react">{REACTIONS.map((e) => <button key={e} onClick={() => react(e)} aria-label={`React ${e}`}>{e}</button>)}</div>}
          </span>
          <button className={`mt-tool ${meP?.hand ? 'on' : ''}`} onClick={hand} aria-pressed={!!meP?.hand}>{ic.hand}<span>{meP?.hand ? 'Lower hand' : 'Raise hand'}</span></button>
          <button className={`mt-tool ${boardOpen ? 'on' : ''}`} onClick={() => setBoardOpen((v) => !v)}>{ic.board}<span>Whiteboard</span></button>
          <button className={`mt-tool ${panel === 'polls' ? 'on' : ''}`} onClick={() => setPanel(panel === 'polls' ? null : 'polls')}>{ic.poll}<span>Polls</span>{state?.polls.some((p) => p.open && p.myVote === null) && <i className="mt-badge dot" />}</button>
          {amManager && <button className={`mt-tool ${panel === 'rooms' ? 'on' : ''}`} onClick={() => setPanel(panel === 'rooms' ? null : 'rooms')}>{ic.rooms}<span>Breakouts</span></button>}
          <span className="mt-pop-wrap">
            <button className={`mt-tool ${showMore ? 'on' : ''}`} onClick={() => setShowMore((v) => !v)}>{ic.gear}<span>More</span></button>
            {showMore && (
              <div className="mt-pop menu" onClick={() => setShowMore(false)}>
                <button onClick={toggleBlur} disabled={blurBusy || !camTrack}>{ic.blur} {blur ? 'Turn off blur' : blurBusy ? 'Starting blur…' : 'Blur my background'}</button>
                {state?.captions && <button onClick={() => setCcHidden((v) => !v)}>{ic.cc} {ccHidden ? 'Show captions' : 'Hide captions'}</button>}
                {amManager && <button onClick={toggleRecord}>{ic.rec} {recStop ? 'Stop recording' : 'Record on this computer'}</button>}
                {amManager && <button onClick={() => setPanel('settings')}>{ic.gear} Host settings</button>}
                <button onClick={copyInvite}>{ic.link} Copy invite</button>
              </div>
            )}
          </span>
          <span className="mt-pop-wrap">
            <button className="mt-leave" onClick={() => (meP?.role === 'host' ? setShowLeave((v) => !v) : leave(false))}>{meP?.role === 'host' ? 'End' : 'Leave'}</button>
            {showLeave && (
              <div className="mt-pop menu right">
                <button className="danger" onClick={() => leave(true)}>End meeting for all</button>
                <button onClick={() => leave(false)}>Leave meeting</button>
              </div>
            )}
          </span>
        </footer>

        {showInvite && (
          <div className="mt-modal-back" onClick={() => setShowInvite(false)}>
            <div className="mt-card mt-invite" role="dialog" aria-label="Invite people" onClick={(e) => e.stopPropagation()}>
              <h2>Invite people</h2>
              <p className="mt-muted">Meeting code <b>{code}</b>{state?.passcode ? <> · Passcode <b>{state.passcode}</b></> : null}</p>
              <input readOnly value={meetLink(code, state?.passcode || null)} onFocus={(e) => e.target.select()} aria-label="Join link" />
              <button className="btn-primary" onClick={copyInvite}>Copy invite</button>
              {amManager && <EmailInviteForm code={code} />}
              {amManager && conversations.length > 0 && (
                <>
                  <p className="mt-muted">Or send a meeting card to a chat:</p>
                  <div className="mt-invite-list">
                    {conversations.slice(0, 30).map((c) => (
                      <button key={c.user._id} className="mt-person" onClick={() => sendInvite(c)}>
                        <Avatar user={c.user} size={30} /><span className="mt-person-name">{c.user.name}</span><span className="mt-small">Send</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <button className="link-btn" onClick={() => setShowInvite(false)}>Done</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return createPortal(
    <div className="meet" role="dialog" aria-modal="true" aria-label={`Meeting ${info?.title || ''}`}>
      {body}
      <div className="mt-toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className="mt-toast">{t.text}</div>)}</div>
    </div>,
    document.body,
  );
}
