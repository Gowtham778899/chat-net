// Full-screen study room: group video with a shared focus/break timer. Styles: styles/study.css
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { chime, mmss, notifyBrowser } from './Study';

const FALLBACK_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }];

function Tile({ stream, name, cam, mic, me, host }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && stream && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  const showVideo = stream && cam;
  return (
    <div className={`rm-tile ${showVideo ? 'video' : ''}`}>
      <video ref={ref} autoPlay playsInline muted={me} className={me ? 'mirror' : ''} style={{ display: showVideo ? 'block' : 'none' }} />
      {!showVideo && <div className="rm-avatar">{(name || '?')[0].toUpperCase()}</div>}
      <span className="rm-name">{me ? 'You' : name}{host ? ' · host' : ''} {mic ? '🎙️' : '🔇'}</span>
    </div>
  );
}

// Group video study room (everyone connects to everyone, max 6) with a shared Pomodoro timer
export default function StudyRoom({ id, me, socket, onClose }) {
  const [room, setRoom] = useState(null);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const [local, setLocal] = useState(null);
  const [remote, setRemote] = useState({}); // sid -> MediaStream
  const [cam, setCam] = useState(true);
  const [mic, setMic] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState('');
  const pcs = useRef(new Map());
  const localRef = useRef(null);
  const ice = useRef(FALLBACK_ICE);
  const mySid = useRef(null);

  const signal = useCallback((to, data) => socket.emit('room:signal', { id, to, data }), [socket, id]);
  const peer = useCallback((sid) => {
    if (pcs.current.has(sid)) return pcs.current.get(sid);
    const pc = new RTCPeerConnection({ iceServers: ice.current });
    localRef.current?.getTracks().forEach((t) => pc.addTrack(t, localRef.current));
    pc.onicecandidate = (e) => e.candidate && signal(sid, { candidate: e.candidate.toJSON() });
    pc.ontrack = (e) => setRemote((r) => ({ ...r, [sid]: e.streams[0] || new MediaStream([e.track]) }));
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.restartIce?.(); };
    pcs.current.set(sid, pc);
    return pc;
  }, [signal]);
  const drop = (sid) => { pcs.current.get(sid)?.close(); pcs.current.delete(sid); setRemote((r) => { const n = { ...r }; delete n[sid]; return n; }); };

  // Join: camera/mic first (if allowed), then connect to everyone already in the room
  useEffect(() => {
    let alive = true;
    (async () => {
      try { const d = await api('/ice'); if (d.iceServers?.length) ice.current = d.iceServers; } catch { /* use fallback */ }
      let stream = null;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } }); }
      catch { try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { stream = null; } }
      if (!alive) { stream?.getTracks().forEach((t) => t.stop()); return; }
      if (stream) {
        stream.getAudioTracks().forEach((t) => { t.enabled = false; }); // join muted
        localRef.current = stream; setLocal(stream);
        setCam(stream.getVideoTracks().length > 0);
      } else setCam(false);
      socket.emit('room:join', { id }, async (res) => {
        if (!alive) return;
        if (res?.error) { setError(res.error); return; }
        mySid.current = res.me; setRoom(res.room);
        socket.emit('room:media', { id, cam: !!stream?.getVideoTracks().length, mic: false });
        for (const sid of res.peers) {
          const pc = peer(sid);
          await pc.setLocalDescription(await pc.createOffer());
          signal(sid, { sdp: pc.localDescription.toJSON() });
        }
      });
    })();
    return () => { alive = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onSignal = async ({ id: rid, from, data }) => {
      if (rid !== id) return;
      const pc = peer(from);
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); signal(from, { sdp: pc.localDescription.toJSON() }); }
        } else if (data.candidate) await pc.addIceCandidate(data.candidate).catch(() => {});
      } catch (err) { console.warn('room signal', err); }
    };
    const onState = (r) => r.id === id && setRoom(r);
    const onLeft = ({ sid }) => drop(sid);
    const onPhase = ({ phase }) => {
      chime();
      const msg = phase === 'break' ? '🎉 Focus round done! Take a break.' : '📚 Break over. Back to focus!';
      setToast(msg); notifyBrowser('Study room', msg); setTimeout(() => setToast(''), 5000);
    };
    const onEnded = ({ id: rid }) => rid === id && setEnded(true);
    socket.on('room:signal', onSignal); socket.on('room:state', onState); socket.on('room:left', onLeft); socket.on('room:phase', onPhase); socket.on('room:ended', onEnded);
    return () => { socket.off('room:signal', onSignal); socket.off('room:state', onState); socket.off('room:left', onLeft); socket.off('room:phase', onPhase); socket.off('room:ended', onEnded); };
  }, [socket, id, peer, signal]);

  // Leave cleanly
  useEffect(() => () => {
    socket.emit('room:leave', { id });
    pcs.current.forEach((pc) => pc.close()); pcs.current.clear();
    localRef.current?.getTracks().forEach((t) => t.stop());
  }, [socket, id]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);

  const toggleMic = () => { const on = !mic; localRef.current?.getAudioTracks().forEach((t) => { t.enabled = on; }); setMic(on); socket.emit('room:media', { id, cam, mic: on }); };
  const toggleCam = () => { const on = !cam; localRef.current?.getVideoTracks().forEach((t) => { t.enabled = on; }); setCam(on); socket.emit('room:media', { id, cam: on, mic }); };
  const timer = (action) => socket.emit('room:timer', { id, action }, (r) => r?.error && setToast(r.error));
  const endRoom = () => { if (confirm('End the room for everyone?')) socket.emit('room:end', { id }, () => {}); };

  const t = room?.timer;
  const total = ((t?.phase === 'break' ? room?.brk : room?.focus) || 25) * 60000;
  const left = t?.running ? new Date(t.endsAt) - now : t?.left ?? total;
  const amHost = room && room.host === me._id;
  const others = (room?.members || []).filter((m) => m.sid !== mySid.current);

  return createPortal(
    <div className="rm" role="dialog" aria-modal="true" aria-label="Study room">
      <div className="rm-top">
        <div><strong>🎥 {room?.name || 'Study room'}</strong><small>{room ? `${room.members.length}/${room.max} people · host ${room.hostName}` : 'Joining…'}</small></div>
        <button className="icon-btn light" onClick={onClose} aria-label="Leave">✕</button>
      </div>
      {error || ended ? (
        <div className="rm-msg"><p>{error || 'This study room has ended.'}</p><button className="btn-primary" onClick={onClose}>Close</button></div>
      ) : (
        <>
          <div className={`rm-timer ${t?.phase || 'idle'}`}>
            <small>{t?.phase === 'focus' ? `Focus · round ${t.round}` : t?.phase === 'break' ? 'Break' : 'Timer not started'}</small>
            <b>{mmss(left)}</b>
            {amHost ? (
              <div className="rm-tctl">
                {t?.running ? <button onClick={() => timer('pause')}>Pause</button> : <button onClick={() => timer('start')}>{t?.phase === 'idle' ? 'Start focus' : 'Resume'}</button>}
                {t?.phase !== 'idle' && <button onClick={() => timer('skip')}>Skip</button>}
                {t?.phase !== 'idle' && <button onClick={() => timer('reset')}>Reset</button>}
              </div>
            ) : <small className="rm-hint">The host controls the timer</small>}
          </div>
          <div className={`rm-grid n${Math.min(6, others.length + 1)}`}>
            <Tile me stream={local} name={me.name} cam={cam && !!local?.getVideoTracks().length} mic={mic} host={amHost} />
            {others.map((m) => <Tile key={m.sid} stream={remote[m.sid]} name={m.name} cam={m.cam} mic={m.mic} host={m.userId === room.host} />)}
          </div>
          <div className="rm-ctl">
            <button className={`ctl ${mic ? '' : 'off'}`} onClick={toggleMic} disabled={!local} aria-label={mic ? 'Mute' : 'Unmute'}>{mic ? '🎙️' : '🔇'}</button>
            <button className={`ctl ${cam ? '' : 'off'}`} onClick={toggleCam} disabled={!local?.getVideoTracks().length} aria-label={cam ? 'Camera off' : 'Camera on'}>{cam ? '📷' : '🚫'}</button>
            <button className="ctl decline" onClick={onClose} aria-label="Leave room">⏏</button>
            {amHost && <button className="rm-end" onClick={endRoom}>End for all</button>}
          </div>
          {!local && <p className="rm-note">No camera or microphone access. You can still follow the timer.</p>}
        </>
      )}
      {toast && <div className="app-toast">{toast}</div>}
    </div>,
    document.body
  );
}
