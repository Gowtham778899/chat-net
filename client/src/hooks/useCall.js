// Call logic (WebRTC): start/answer/end calls, mute, camera, and talking to the server about the call.
import { useCallback, useEffect, useRef, useState } from 'react';
import { makeId } from '../utils';
import { api } from '../api';

// Public STUN servers let two browsers find each other.
// For calls across strict mobile/office networks, add a TURN server (see README).
const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ...(import.meta.env.VITE_TURN_URL
    ? [
        {
          urls: import.meta.env.VITE_TURN_URL.split(','),
          username: import.meta.env.VITE_TURN_USERNAME,
          credential: import.meta.env.VITE_TURN_CREDENTIAL,
        },
      ]
    : []),
];

// Ask our server for STUN + TURN servers (TURN relays calls when a direct path is blocked)
let iceCache = { at: 0, servers: null };
async function getIceServers() {
  if (iceCache.servers && Date.now() - iceCache.at < 30 * 60 * 1000) return iceCache.servers;
  try {
    const { iceServers } = await api('/ice');
    if (Array.isArray(iceServers) && iceServers.length) {
      iceCache = { at: Date.now(), servers: iceServers };
      return iceServers;
    }
  } catch {
    /* fall back to the built-in list */
  }
  return ICE_SERVERS;
}

const CONNECT_TIMEOUT_MS = 30 * 1000;

const END_MESSAGES = {
  declined: 'Call declined',
  busy: 'User is on another call',
  blocked: "You can't call this person",
  focus: "They're in focus mode right now. Try again later",
  'no-answer': 'No answer',
  disconnected: 'Call ended',
  hangup: 'Call ended',
  failed: 'Could not connect. The network may be blocking calls',
  lost: 'Connection lost',
  media: 'Could not access microphone/camera',
};

// Wait until the browser has gathered its network candidates, so the offer/answer
// contains everything needed (keeps signaling simple: one message each way).
function waitForIce(pc, timeout = 3000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      clearTimeout(t);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    const t = setTimeout(done, timeout);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

async function getMedia(kind) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Calls need HTTPS (or localhost) and a modern browser.');
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: kind === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
  });
}

// Simple ringtone using the Web Audio API (no sound files needed)
function createRinger() {
  let ctx, timer;
  const beep = (freqs, dur) => {
    freqs.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.02);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + dur);
    });
  };
  return {
    start(type) {
      this.stop();
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const play = () =>
          type === 'incoming' ? (beep([880, 660], 0.35), setTimeout(() => ctx && beep([880, 660], 0.35), 450)) : beep([440], 1.2);
        play();
        timer = setInterval(play, type === 'incoming' ? 2000 : 3000);
      } catch {
        /* audio not allowed yet */
      }
    },
    stop() {
      clearInterval(timer);
      timer = null;
      if (ctx) ctx.close().catch(() => {});
      ctx = null;
    },
  };
}

export default function useCall(socket) {
  // call: { id, peer, kind, direction: 'outgoing'|'incoming', status, startedAt, endReason }
  const [call, setCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  const callRef = useRef(null);
  const pcRef = useRef(null);
  const localRef = useRef(null);
  const offerRef = useRef(null);
  const ringer = useRef(null);
  const connectTimer = useRef(null);
  if (!ringer.current) ringer.current = createRinger();

  const update = useCallback((patch) => {
    setCall((prev) => {
      const next = prev ? { ...prev, ...patch } : null;
      callRef.current = next;
      return next;
    });
  }, []);

  const cleanup = useCallback(() => {
    clearTimeout(connectTimer.current);
    ringer.current.stop();
    pcRef.current?.close();
    pcRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    offerRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOff(false);
  }, []);

  // Show "Call ended" (or a reason) for a moment, then close the call screen
  const finish = useCallback(
    (reason = 'hangup') => {
      const current = callRef.current;
      if (!current) return;
      cleanup();
      if (current.status === 'incoming') {
        callRef.current = null;
        setCall(null);
        return;
      }
      update({ status: 'ended', endReason: END_MESSAGES[reason] || 'Call ended' });
      const id = current.id;
      setTimeout(() => {
        if (callRef.current?.id === id) {
          callRef.current = null;
          setCall(null);
        }
      }, 1600);
    },
    [cleanup, update]
  );

  const createPeer = useCallback(
    (stream, iceServers) => {
      const pc = new RTCPeerConnection({ iceServers: iceServers || ICE_SERVERS });
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const remote = new MediaStream();
      pc.ontrack = (e) => {
        const tracks = e.streams[0] ? e.streams[0].getTracks() : [e.track];
        tracks.forEach((t) => !remote.getTrackById(t.id) && remote.addTrack(t));
        setRemoteStream(new MediaStream(remote.getTracks()));
      };
      pc.onconnectionstatechange = () => {
        if (pc !== pcRef.current) return;
        if (pc.connectionState === 'connected' && callRef.current?.status !== 'connected') {
          clearTimeout(connectTimer.current);
          ringer.current.stop();
          update({ status: 'connected', startedAt: Date.now() });
        } else if (pc.connectionState === 'failed') {
          const wasConnected = callRef.current?.status === 'connected';
          const id = callRef.current?.id;
          if (id) socket.emit('call:end', { callId: id, reason: wasConnected ? 'lost' : 'failed' });
          finish(wasConnected ? 'lost' : 'failed');
        }
      };
      pcRef.current = pc;
      return pc;
    },
    [socket, update, finish]
  );

  // If the browsers can't reach each other, don't stay on "Connecting…" forever
  const startConnectTimer = useCallback(
    (id) => {
      clearTimeout(connectTimer.current);
      connectTimer.current = setTimeout(() => {
        if (callRef.current?.id === id && callRef.current.status === 'connecting') {
          socket.emit('call:end', { callId: id, reason: 'failed' });
          finish('failed');
        }
      }, CONNECT_TIMEOUT_MS);
    },
    [socket, finish]
  );

  // ---------- Actions ----------
  const startCall = useCallback(
    async (peer, kind) => {
      if (!socket || callRef.current) return;
      const id = makeId();
      const initial = { id, peer, kind, direction: 'outgoing', status: 'calling', startedAt: null };
      callRef.current = initial;
      setCall(initial);

      let stream;
      try {
        stream = await getMedia(kind);
      } catch (err) {
        console.warn(err);
        update({ status: 'ended', endReason: err.message?.includes('HTTPS') ? err.message : END_MESSAGES.media });
        setTimeout(() => callRef.current?.id === id && (callRef.current = null, setCall(null)), 2500);
        return;
      }
      if (callRef.current?.id !== id) return stream.getTracks().forEach((t) => t.stop());

      localRef.current = stream;
      setLocalStream(stream);
      const pc = createPeer(stream, await getIceServers());
      if (callRef.current?.id !== id) return;
      await pc.setLocalDescription(await pc.createOffer());
      await waitForIce(pc);
      if (callRef.current?.id !== id) return;

      socket.emit('call:invite', { callId: id, to: peer._id, kind, offer: pc.localDescription.toJSON() }, (res) => {
        if (callRef.current?.id !== id) return;
        if (!res?.ok) return finish(res?.reason === 'busy' ? 'busy' : res?.reason === 'blocked' ? 'blocked' : res?.reason === 'focus' ? 'focus' : 'hangup');
        update({ status: res.ringing ? 'ringing' : 'calling' });
        ringer.current.start('outgoing');
      });
    },
    [socket, createPeer, update, finish]
  );

  const accept = useCallback(async () => {
    const current = callRef.current;
    if (!current || current.status !== 'incoming') return;
    ringer.current.stop();
    update({ status: 'connecting' });

    let stream;
    try {
      stream = await getMedia(current.kind);
    } catch (err) {
      console.warn(err);
      socket.emit('call:reject', { callId: current.id });
      return finish('media');
    }
    if (callRef.current?.id !== current.id) return stream.getTracks().forEach((t) => t.stop());

    localRef.current = stream;
    setLocalStream(stream);
    startConnectTimer(current.id);
    const pc = createPeer(stream, await getIceServers());
    if (callRef.current?.id !== current.id) return;
    await pc.setRemoteDescription(offerRef.current);
    await pc.setLocalDescription(await pc.createAnswer());
    await waitForIce(pc);
    if (callRef.current?.id !== current.id) return;
    socket.emit('call:answer', { callId: current.id, answer: pc.localDescription.toJSON() });
  }, [socket, createPeer, update, finish, startConnectTimer]);

  const decline = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    socket.emit('call:reject', { callId: current.id });
    finish('declined');
  }, [socket, finish]);

  const hangup = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    if (current.status === 'ended') {
      callRef.current = null;
      setCall(null);
      return;
    }
    socket.emit('call:end', { callId: current.id });
    finish('hangup');
  }, [socket, finish]);

  const toggleMute = useCallback(() => {
    const track = localRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  }, []);

  const toggleCamera = useCallback(() => {
    const track = localRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCameraOff(!track.enabled);
  }, []);

  // ---------- Socket events ----------
  useEffect(() => {
    if (!socket) return;

    const onIncoming = ({ callId, from, kind, offer }) => {
      if (callRef.current) return; // server prevents this, but be safe
      offerRef.current = offer;
      const c = { id: callId, peer: from, kind, direction: 'incoming', status: 'incoming', startedAt: null };
      callRef.current = c;
      setCall(c);
      ringer.current.start('incoming');
    };

    const onAnswered = async ({ callId, answer }) => {
      if (callRef.current?.id !== callId || !pcRef.current) return;
      ringer.current.stop();
      update({ status: 'connecting' });
      startConnectTimer(callId);
      try {
        await pcRef.current.setRemoteDescription(answer);
      } catch (err) {
        console.error(err);
        socket.emit('call:end', { callId });
        finish('failed');
      }
    };

    const onEnded = ({ callId, reason }) => {
      if (callRef.current?.id !== callId) return;
      if (reason === 'answered-elsewhere' || reason === 'declined-elsewhere') {
        cleanup();
        callRef.current = null;
        setCall(null);
        return;
      }
      finish(reason);
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:answered', onAnswered);
    socket.on('call:ended', onEnded);
    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:answered', onAnswered);
      socket.off('call:ended', onEnded);
    };
  }, [socket, update, finish, cleanup, startConnectTimer]);

  // Hang up if the tab is closed mid-call
  useEffect(() => {
    const onUnload = () => {
      if (callRef.current && callRef.current.status !== 'ended') socket?.emit('call:end', { callId: callRef.current.id });
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [socket]);

  useEffect(() => () => cleanup(), [cleanup]);

  return { call, localStream, remoteStream, muted, cameraOff, startCall, accept, decline, hangup, toggleMute, toggleCamera };
}
