// Screen view: an owner watches another admin's screen live, with that admin's OK.
// Server side: server/src/admin/screenView.js. Styles: admin-glass.css (.sv-*).
//
//   ScreenViewer     the owner's window: "Waiting…" -> live video -> ended
//   ScreenShareHost  always mounted for every admin: shows the "wants to see your
//                    screen" pop-up, shares the screen, and shows the red bar
//
// The sharer creates the WebRTC offer; the viewer only receives video.
import { useEffect, useRef, useState } from 'react';
import { adminApi } from './adminApi';

const FALLBACK_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const getIce = () => adminApi('/meetings/ice').then((d) => (d.iceServers?.length ? d.iceServers : FALLBACK_ICE)).catch(() => FALLBACK_ICE);

// Why a session ended, in plain words
const ENDED = {
  declined: 'They declined.',
  'no-answer': "They didn't answer within a minute.",
  'sharer-stopped': 'They stopped sharing.',
  'viewer-stopped': 'You stopped viewing.',
  disconnected: 'The connection closed.',
};

// One peer connection that buffers ICE candidates until the other side's description is set
function makePeer(iceServers, send, onTrack) {
  const pc = new RTCPeerConnection({ iceServers });
  const waiting = [];
  pc.onicecandidate = (e) => e.candidate && send({ candidate: e.candidate.toJSON() });
  if (onTrack) pc.ontrack = (e) => onTrack(e.streams[0] || new MediaStream([e.track]));
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.restartIce?.(); };
  pc.handle = async (data) => {
    if (data.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else waiting.push(data.candidate);
      return null;
    }
    await pc.setRemoteDescription(data.sdp);
    for (const c of waiting.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    return data.sdp.type;
  };
  return pc;
}

// ---------------- Owner side ----------------
export function ScreenViewer({ socket, target, onClose, toast }) {
  const [state, setState] = useState({ step: 'asking' }); // asking -> connecting -> live -> ended
  const video = useRef(null);
  const session = useRef(null); // { id, pc }

  useEffect(() => {
    let alive = true;
    const send = (data) => session.current && socket.emit('sv:signal', { id: session.current.id, data });

    socket.emit('sv:request', { adminId: target._id }, (r) => {
      if (!alive) return;
      if (r.error) return setState({ step: 'ended', why: r.error });
      session.current = { id: r.id };
    });
    const early = []; // signals that arrive before our connection is ready
    const handle = async (pc, data) => {
      if ((await pc.handle(data)) === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        send({ sdp: pc.localDescription.toJSON() });
      }
    };
    const onAccepted = async ({ id }) => {
      if (id !== session.current?.id) return;
      setState({ step: 'connecting' });
      const pc = makePeer(await getIce(), send, (stream) => {
        if (video.current) video.current.srcObject = stream;
        setState({ step: 'live' });
      });
      session.current.pc = pc;
      for (const d of early.splice(0)) await handle(pc, d);
    };
    const onSignal = async ({ id, data }) => {
      if (id !== session.current?.id) return;
      if (!session.current.pc) return early.push(data);
      await handle(session.current.pc, data);
    };
    const onEnded = ({ id, why }) => {
      if (id !== session.current?.id) return;
      session.current.pc?.close();
      setState({ step: 'ended', why: ENDED[why] || 'The session ended.' });
    };
    socket.on('sv:accepted', onAccepted);
    socket.on('sv:signal', onSignal);
    socket.on('sv:ended', onEnded);
    return () => {
      alive = false;
      socket.off('sv:accepted', onAccepted); socket.off('sv:signal', onSignal); socket.off('sv:ended', onEnded);
      if (session.current) { socket.emit('sv:end', { id: session.current.id }); session.current.pc?.close(); }
    };
  }, [socket, target._id]);

  const stop = () => { if (session.current) socket.emit('sv:end', { id: session.current.id }); onClose(); };
  const full = () => video.current?.requestFullscreen?.().catch(() => toast('Full screen is not available here', 'warn'));

  return (
    <div className="sv-window" role="dialog" aria-label={`${target.name}'s screen`}>
      <header className="sv-head">
        <span className={`sv-dot ${state.step === 'live' ? 'on' : ''}`} />
        <strong>{target.name}'s screen</strong>
        <span className="adm-muted">
          {state.step === 'asking' && 'Waiting for them to accept…'}
          {state.step === 'connecting' && 'Connecting…'}
          {state.step === 'live' && 'Live'}
          {state.step === 'ended' && state.why}
        </span>
        <div className="sv-head-actions adm-actions row">
          {state.step === 'live' && <button className="ghost" onClick={full}>Full screen</button>}
          <button className="danger" onClick={stop}>{state.step === 'ended' ? 'Close' : 'Stop viewing'}</button>
        </div>
      </header>
      <div className="sv-body">
        <video ref={video} autoPlay playsInline muted style={{ display: state.step === 'live' ? 'block' : 'none' }} />
        {state.step !== 'live' && <p className="sv-wait">{state.step === 'ended' ? state.why : `${target.name} gets a pop-up and must click Share.`}</p>}
      </div>
    </div>
  );
}

// ---------------- Admin (sharer) side ----------------
export function ScreenShareHost({ socket, toast }) {
  const [ask, setAsk] = useState(null);   // { id, from } while the pop-up is open
  const [live, setLive] = useState(null); // { id, from } while sharing
  const share = useRef(null);             // { stream, pc }

  const stopLocal = () => {
    share.current?.stream.getTracks().forEach((t) => t.stop());
    share.current?.pc.close();
    share.current = null;
    setLive(null);
  };

  useEffect(() => {
    if (!socket) return;
    const onRequest = (r) => setAsk(r);
    const onSignal = async ({ id, data }) => { if (share.current?.id === id) await share.current.pc.handle(data); };
    const onEnded = ({ id, why }) => {
      setAsk((a) => (a?.id === id ? null : a));
      if (share.current?.id === id) {
        stopLocal();
        if (why === 'viewer-stopped') toast('The owner stopped viewing your screen');
      }
    };
    socket.on('sv:request', onRequest);
    socket.on('sv:signal', onSignal);
    socket.on('sv:ended', onEnded);
    return () => { socket.off('sv:request', onRequest); socket.off('sv:signal', onSignal); socket.off('sv:ended', onEnded); };
  }, [socket, toast]);

  // "Share my screen": the click lets the browser open its screen picker
  const accept = async () => {
    const req = ask;
    setAsk(null);
    let stream;
    try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false }); }
    catch { socket.emit('sv:answer', { id: req.id, accept: false }); return toast('Screen sharing was cancelled', 'warn'); }

    const send = (data) => socket.emit('sv:signal', { id: req.id, data });
    const pc = makePeer(await getIce(), send);
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    stream.getVideoTracks()[0].onended = () => { socket.emit('sv:end', { id: req.id }); stopLocal(); }; // browser's own "Stop sharing"
    share.current = { id: req.id, stream, pc };
    setLive(req);

    socket.emit('sv:answer', { id: req.id, accept: true });
    await pc.setLocalDescription(await pc.createOffer());
    send({ sdp: pc.localDescription.toJSON() });
  };
  const decline = () => { socket.emit('sv:answer', { id: ask.id, accept: false }); setAsk(null); };
  const stop = () => { socket.emit('sv:end', { id: live.id }); stopLocal(); };

  return (
    <>
      {ask && (
        <div className="sv-ask" role="alertdialog" aria-label="Screen view request">
          <strong>{ask.from} wants to see your screen</strong>
          <p className="adm-muted">You choose what to share (one tab, one window or the whole screen) and can stop at any time.</p>
          <div className="adm-actions row">
            <button onClick={accept}>Share my screen</button>
            <button className="ghost" onClick={decline}>Decline</button>
          </div>
        </div>
      )}
      {live && (
        <div className="sv-bar" role="status">
          <span className="sv-dot on" /> {live.from} is viewing your screen
          <button onClick={stop}>Stop sharing</button>
        </div>
      )}
    </>
  );
}
