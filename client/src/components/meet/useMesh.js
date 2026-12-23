// The video connections of a meeting. Everyone in the same room (main room or
// the same breakout room) connects directly to everyone else ("mesh").
//
// To avoid two people calling each other at the same moment, the person whose
// socket id sorts FIRST always makes the call (sends the offer).
//
// Each connection always has one audio and one video slot, so turning the
// camera on/off, sharing the screen or blurring only swaps the track
// (replaceTrack) and never needs a new offer. The caller creates the two
// slots; the answerer fills the slots the offer brought (see onSignal).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';

const FALLBACK_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

export default function useMesh({ socket, meSid, peersInMyRoom, audioTrack, videoTrack }) {
  const pcs = useRef(new Map());          // sid -> RTCPeerConnection
  const ice = useRef(FALLBACK_ICE);
  const tracks = useRef({ audio: audioTrack, video: videoTrack });
  const [streams, setStreams] = useState({}); // sid -> MediaStream of what they send

  // Load the STUN/TURN servers first, so connections can use the TURN relay
  // (needed when people are on different networks). Connections wait for it (max 4 s).
  const iceReady = useRef(null);
  if (!iceReady.current) {
    iceReady.current = Promise.race([
      api('/ice').then((d) => { if (d.iceServers?.length) ice.current = d.iceServers; }).catch(() => {}),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  }

  const signal = useCallback((to, data) => socket.emit('meet:signal', { to, data }), [socket]);

  // Make (or get) the connection to one person
  const connect = useCallback((sid, caller = false) => {
    if (pcs.current.has(sid)) return pcs.current.get(sid);
    const pc = new RTCPeerConnection({ iceServers: ice.current });
    const stream = new MediaStream();
    if (caller) {
      pc.addTransceiver(tracks.current.audio || 'audio', { direction: 'sendrecv' });
      pc.addTransceiver(tracks.current.video || 'video', { direction: 'sendrecv' });
    }
    pc.ontrack = (e) => {
      stream.getTracks().filter((t) => t.kind === e.track.kind).forEach((t) => stream.removeTrack(t));
      stream.addTrack(e.track);
      setStreams((s) => ({ ...s, [sid]: stream }));
    };
    pc.onicecandidate = (e) => e.candidate && signal(sid, { candidate: e.candidate.toJSON() });
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.restartIce?.(); };
    pc.pending = []; // ICE candidates that arrive before the offer/answer
    pcs.current.set(sid, pc);
    return pc;
  }, [signal]);

  const drop = useCallback((sid) => {
    pcs.current.get(sid)?.close();
    pcs.current.delete(sid);
    setStreams((s) => { const n = { ...s }; delete n[sid]; return n; });
  }, []);

  // Keep connections in line with who is in my room
  const wanted = peersInMyRoom.join(',');
  useEffect(() => {
    if (!meSid) return;
    const want = new Set(peersInMyRoom);
    for (const sid of [...pcs.current.keys()]) if (!want.has(sid)) drop(sid);
    for (const sid of want) {
      if (pcs.current.has(sid) || !(meSid < sid)) continue; // the other side will call me
      iceReady.current.then(() => {
        if (pcs.current.has(sid)) return;
        const pc = connect(sid, true);
        pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => signal(sid, { sdp: pc.localDescription.toJSON() })).catch(() => {});
      });
    }
  }, [meSid, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Offers, answers and ICE candidates from others
  useEffect(() => {
    const onSignal = async ({ from, data }) => {
      await iceReady.current;
      const pc = connect(from);
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          for (const c of pc.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          if (data.sdp.type === 'offer') {
            // Put my mic and camera into the slots the caller offered
            for (const tr of pc.getTransceivers()) {
              const kind = tr.receiver.track?.kind;
              const mine = kind === 'audio' ? tracks.current.audio : kind === 'video' ? tracks.current.video : null;
              tr.direction = 'sendrecv';
              if (mine && tr.sender.track !== mine) await tr.sender.replaceTrack(mine).catch(() => {});
            }
            await pc.setLocalDescription(await pc.createAnswer());
            signal(from, { sdp: pc.localDescription.toJSON() });
          }
        } else if (data.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
          else pc.pending.push(data.candidate);
        }
      } catch (err) { console.warn('meet signal', err); }
    };
    const onLeft = ({ sid }) => drop(sid);
    socket.on('meet:signal', onSignal); socket.on('meet:left', onLeft);
    return () => { socket.off('meet:signal', onSignal); socket.off('meet:left', onLeft); };
  }, [socket, connect, drop, signal]);

  // My mic or video track changed: swap it on every connection
  useEffect(() => {
    tracks.current = { audio: audioTrack, video: videoTrack };
    for (const pc of pcs.current.values()) {
      for (const tr of pc.getTransceivers()) {
        const kind = tr.receiver.track?.kind;
        const next = kind === 'audio' ? audioTrack : kind === 'video' ? videoTrack : undefined;
        if (next !== undefined && tr.sender.track !== next) tr.sender.replaceTrack(next || null).catch(() => {});
      }
    }
  }, [audioTrack, videoTrack]);

  // Close everything when leaving
  useEffect(() => () => { for (const pc of pcs.current.values()) pc.close(); pcs.current.clear(); }, []);

  // How loud each person is right now (0–1), from the connection's own stats.
  // (Reading other people's audio through Web Audio can silence it on Safari and
  // some phones, so we never do that.)
  const remoteLevels = useCallback(async () => {
    const out = {};
    await Promise.all([...pcs.current].map(async ([sid, pc]) => {
      try {
        const st = await pc.getStats();
        st.forEach((r) => { if (r.type === 'inbound-rtp' && r.kind === 'audio' && typeof r.audioLevel === 'number') out[sid] = r.audioLevel; });
      } catch { /* closed */ }
    }));
    return out;
  }, []);

  return { streams, remoteLevels };
}
