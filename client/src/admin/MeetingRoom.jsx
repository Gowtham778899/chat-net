import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminApi, fmtAgo } from './adminApi';

const FALLBACK_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const ic = {
  mic: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4" /></svg>,
  micOff: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 3l18 18M9 9v1a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.7-1.3M5 10a7 7 0 0 0 11.9 5M19 10a7 7 0 0 1-.6 2.8M12 17v4" /></svg>,
  cam: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="14" height="12" rx="3" /><path d="M16 10l6-3v10l-6-3z" /></svg>,
  camOff: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l18 18M16 16H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h1M10 6h3a3 3 0 0 1 3 3v3l6-3v10" /></svg>,
  screen: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M9 10l3-3 3 3M12 7v6" /></svg>,
  notes: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>,
  leave: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.7 13.3a16 16 0 0 0 3.6 2.6l1.9-1.9a1.5 1.5 0 0 1 1.6-.3c1 .4 2 .6 3 .7a1.5 1.5 0 0 1 1.3 1.5v3a1.5 1.5 0 0 1-1.6 1.5A19 19 0 0 1 3 4.6 1.5 1.5 0 0 1 4.5 3h3a1.5 1.5 0 0 1 1.5 1.3c.1 1 .3 2 .7 3a1.5 1.5 0 0 1-.3 1.6L7.5 10.8" transform="rotate(135 12 12)" /></svg>,
};

function Tile({ stream, name, cam, mic, me, screen }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && stream && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  const show = stream && (cam || screen);
  return (
    <div className={`mt-tile ${show ? 'video' : ''} ${mic ? 'speaking' : ''}`}>
      <video ref={ref} autoPlay playsInline muted={me} className={me && !screen ? 'mirror' : ''} style={{ display: show ? 'block' : 'none' }} />
      {!show && <div className="mt-tile-av">{(name || '?').trim()[0]?.toUpperCase()}</div>}
      <span className="mt-tile-name">
        <i className={mic ? 'on' : ''}>{mic ? ic.mic : ic.micOff}</i>
        {me ? 'You' : name}{screen ? ' · sharing' : ''}
      </span>
    </div>
  );
}

// Live video room for an admin meeting. Everyone connects to everyone (up to 8 people).
export default function MeetingRoom({ meeting, me, socket, onClose, onEnded, onNotes, toast, minimised, onMinimise, onRestore }) {
  const id = meeting._id;
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState('');
  const [local, setLocal] = useState(null);
  const [remote, setRemote] = useState({});
  const [cam, setCam] = useState(false);
  const [mic, setMic] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState(meeting.notes || '');
  const [notesMeta, setNotesMeta] = useState({ by: meeting.notesUpdatedBy, at: meeting.notesUpdatedAt });
  const [savingNotes, setSavingNotes] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const pcs = useRef(new Map());
  const localRef = useRef(null);
  const camTrack = useRef(null);
  const ice = useRef(FALLBACK_ICE);
  const mySid = useRef(null);
  const joinedAt = useRef(Date.now());
  const dirty = useRef(false);

  const signal = useCallback((to, data) => socket.emit('mt:signal', { id, to, data }), [socket, id]);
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

  // Join: ask for camera + mic (join muted, camera off), then call everyone already in the room
  useEffect(() => {
    let alive = true;
    (async () => {
      try { const d = await adminApi('/meetings/ice'); if (d.iceServers?.length) ice.current = d.iceServers; } catch { /* fallback STUN */ }
      let stream = null;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' } }); }
      catch { try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { stream = null; } }
      if (!alive) { stream?.getTracks().forEach((t) => t.stop()); return; }
      if (stream) {
        stream.getTracks().forEach((t) => { t.enabled = false; });
        localRef.current = stream; setLocal(stream);
        camTrack.current = stream.getVideoTracks()[0] || null;
      }
      socket.emit('mt:join', { id }, async (res) => {
        if (!alive) return;
        if (res?.error) { setError(res.error); return; }
        mySid.current = res.me;
        joinedAt.current = Date.now();
        socket.emit('mt:media', { id, cam: false, mic: false });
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
    const onSignal = async ({ id: mid, from, data }) => {
      if (mid !== id) return;
      const pc = peer(from);
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); signal(from, { sdp: pc.localDescription.toJSON() }); }
        } else if (data.candidate) await pc.addIceCandidate(data.candidate).catch(() => {});
      } catch (err) { console.warn('meeting signal', err); }
    };
    const onState = ({ id: mid, members: list }) => mid === id && setMembers(list);
    const onLeft = ({ id: mid, sid }) => mid === id && drop(sid);
    const onEnd = ({ id: mid, reason }) => { if (mid === id) { setEnded(reason === 'cancelled' ? 'This meeting was cancelled.' : 'The organiser ended this meeting.'); onEnded?.(); } };
    const onNotesLive = ({ id: mid, notes: text, by, at }) => {
      if (mid !== id) return;
      setNotesMeta({ by, at });
      if (!dirty.current) setNotes(text);
      onNotes?.(text, by, at);
    };
    socket.on('mt:signal', onSignal); socket.on('mt:state', onState); socket.on('mt:left', onLeft); socket.on('mt:ended', onEnd); socket.on('mt:notes', onNotesLive);
    return () => { socket.off('mt:signal', onSignal); socket.off('mt:state', onState); socket.off('mt:left', onLeft); socket.off('mt:ended', onEnd); socket.off('mt:notes', onNotesLive); };
  }, [socket, id, peer, signal, onEnded, onNotes]);

  useEffect(() => () => {
    socket.emit('mt:leave', { id });
    pcs.current.forEach((pc) => pc.close()); pcs.current.clear();
    localRef.current?.getTracks().forEach((t) => t.stop());
  }, [socket, id]);

  useEffect(() => { const t = setInterval(() => setElapsed(Date.now() - joinedAt.current), 1000); return () => clearInterval(t); }, []);

  const broadcastMedia = (c, m) => socket.emit('mt:media', { id, cam: c, mic: m });
  const toggleMic = () => { const on = !mic; localRef.current?.getAudioTracks().forEach((t) => { t.enabled = on; }); setMic(on); broadcastMedia(cam || sharing, on); };
  const toggleCam = () => { if (sharing) return; const on = !cam; if (camTrack.current) camTrack.current.enabled = on; setCam(on); broadcastMedia(on, mic); };

  const swapVideo = (track) => pcs.current.forEach((pc) => { const s = pc.getSenders().find((x) => x.track?.kind === 'video'); s?.replaceTrack(track).catch(() => {}); });
  const stopShare = useCallback(() => {
    const scr = localRef.current?.getVideoTracks().find((t) => t !== camTrack.current);
    scr?.stop();
    if (camTrack.current) { swapVideo(camTrack.current); const s = new MediaStream([...(localRef.current?.getAudioTracks() || []), camTrack.current]); localRef.current = s; setLocal(s); }
    setSharing(false);
    broadcastMedia(cam, mic);
  }, [cam, mic]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleShare = async () => {
    if (sharing) return stopShare();
    try {
      const disp = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = disp.getVideoTracks()[0];
      track.onended = () => stopShare();
      if (camTrack.current) swapVideo(track);
      else pcs.current.forEach((pc) => pc.addTrack(track, disp)); // no camera: renegotiate below
      const s = new MediaStream([...(localRef.current?.getAudioTracks() || []), track]);
      localRef.current = s; setLocal(s); setSharing(true);
      if (!camTrack.current) for (const [sid, pc] of pcs.current) { await pc.setLocalDescription(await pc.createOffer()); signal(sid, { sdp: pc.localDescription.toJSON() }); }
      broadcastMedia(true, mic);
    } catch { toast?.('Screen sharing was not started.', 'warn'); }
  };

  const saveNotes = async () => {
    setSavingNotes(true);
    try { const d = await adminApi(`/meetings/${id}/notes`, { method: 'PUT', body: { notes } }); dirty.current = false; setNotesMeta({ by: d.meeting.notesUpdatedBy, at: d.meeting.notesUpdatedAt }); onNotes?.(d.meeting.notes, d.meeting.notesUpdatedBy, d.meeting.notesUpdatedAt); }
    catch (e) { toast?.(e.message, 'error'); }
    finally { setSavingNotes(false); }
  };

  const endForAll = async () => {
    if (!confirm('End this meeting for everyone? The room closes and the meeting moves to Past.')) return;
    try { await adminApi(`/meetings/${id}/end`, { method: 'POST' }); onEnded?.(); onClose(); } catch (e) { toast?.(e.message, 'error'); }
  };

  const others = members.filter((m) => m.sid !== mySid.current);
  const mm = String(Math.floor(elapsed / 60000)).padStart(2, '0');
  const ss = String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0');
  const n = Math.min(8, others.length + 1);

  return createPortal(
    <>
    {minimised && (
      <button className="mt-mini" onClick={onRestore} aria-label="Return to the meeting">
        <span className="mt-live-dot" /><span><strong>{meeting.title}</strong><small>{members.length || 1} in the room · <span className="mt-tnum">{mm}:{ss}</span></small></span>
        <em>Return</em>
      </button>
    )}
    <div className={`mt-room ${minimised ? 'minimised' : ''}`} role="dialog" aria-modal={!minimised} aria-hidden={minimised} aria-label={`Meeting room: ${meeting.title}`}>
      <header className="mt-room-top">
        <div className="mt-room-title">
          <span className="mt-live-dot" />
          <div><strong>{meeting.title}</strong><small>{members.length || 1} in the room · <span className="mt-tnum">{mm}:{ss}</span></small></div>
        </div>
        <button className="adm-btn ghost small" onClick={onMinimise}>Minimise</button>
      </header>
      {error || ended ? (
        <div className="mt-room-msg"><p>{error || ended}</p><button className="adm-btn" onClick={onClose}>Close</button></div>
      ) : (
        <div className={`mt-room-body ${showNotes ? 'with-notes' : ''}`}>
          <div className={`mt-grid n${n}`}>
            <Tile me stream={local} name={me.name} cam={cam} mic={mic} screen={sharing} />
            {others.map((m) => <Tile key={m.sid} stream={remote[m.sid]} name={m.name} cam={m.cam} mic={m.mic} />)}
          </div>
          {showNotes && (
            <aside className="mt-notes-panel">
              <div className="mt-notes-head"><strong>Meeting notes</strong><small>{notesMeta.at ? `Saved by ${notesMeta.by?.name || 'someone'} · ${fmtAgo(notesMeta.at)}` : 'Not saved yet'}</small></div>
              <textarea value={notes} onChange={(e) => { dirty.current = true; setNotes(e.target.value); }} placeholder="Decisions, discussion points, follow-ups…" />
              <button className="adm-btn" onClick={saveNotes} disabled={savingNotes}>{savingNotes ? 'Saving…' : 'Save notes'}</button>
            </aside>
          )}
        </div>
      )}
      {!error && !ended && (
        <footer className="mt-ctl">
          <div className="mt-ctl-pill">
            <button className={`mt-btn ${mic ? 'on' : 'off'}`} onClick={toggleMic} disabled={!local?.getAudioTracks().length} aria-label={mic ? 'Mute' : 'Unmute'} title={mic ? 'Mute' : 'Unmute'}>{mic ? ic.mic : ic.micOff}</button>
            <button className={`mt-btn ${cam ? 'on' : 'off'}`} onClick={toggleCam} disabled={!camTrack.current || sharing} aria-label={cam ? 'Turn camera off' : 'Turn camera on'} title={cam ? 'Camera off' : 'Camera on'}>{cam ? ic.cam : ic.camOff}</button>
            {navigator.mediaDevices?.getDisplayMedia && <button className={`mt-btn ${sharing ? 'active' : ''}`} onClick={toggleShare} aria-label={sharing ? 'Stop sharing' : 'Share screen'} title={sharing ? 'Stop sharing' : 'Share screen'}>{ic.screen}</button>}
            <button className={`mt-btn ${showNotes ? 'active' : ''}`} onClick={() => setShowNotes((v) => !v)} aria-label="Notes" title="Notes">{ic.notes}</button>
            <button className="mt-btn leave" onClick={onClose} aria-label="Leave meeting" title="Leave">{ic.leave}</button>
          </div>
          {meeting.canManage && <button className="mt-end" onClick={endForAll}>End for everyone</button>}
          {!local && <small className="mt-ctl-note">No camera or microphone access — you can still listen and take notes.</small>}
        </footer>
      )}
    </div>
    </>,
    document.body
  );
}
