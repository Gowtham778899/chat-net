import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import Background3D from './Background3D';
import { formatDuration } from '../utils';
import { EndCallIcon, MicIcon, MicOffIcon, PhoneIcon, VideoIcon, VideoOffIcon } from './Icons';

function useAttach(stream) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream || null;
  }, [stream]);
  return ref;
}

function Timer({ startedAt }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <>{formatDuration(Math.max(0, Math.floor((now - startedAt) / 1000)))}</>;
}

const STATUS_TEXT = {
  calling: 'Calling…',
  ringing: 'Ringing…',
  connecting: 'Connecting…',
};

export default function CallScreen({ c }) {
  const { call, localStream, remoteStream, muted, cameraOff, accept, decline, hangup, toggleMute, toggleCamera } = c;
  const localRef = useAttach(localStream);
  const remoteRef = useAttach(remoteStream);
  const audioRef = useAttach(remoteStream);

  if (!call) return null;
  const { peer, kind, status } = call;
  const isVideo = kind === 'video';
  const hasRemoteVideo = isVideo && status === 'connected' && remoteStream?.getVideoTracks().length > 0;

  // ---------- Incoming call ----------
  if (status === 'incoming') {
    return (
      <div className="call-screen incoming" role="dialog" aria-label="Incoming call">
        <Background3D points={140} particles={80} scale={0.4} offsetY={-0.12} opacity={0.7} />
        <div className="call-info">
          <div className="orbit3d"><i /><i /><i /><div className="pulse-ring"><Avatar user={peer} size={112} /></div></div>
          <h2>{peer.name}</h2>
          <p>Incoming {isVideo ? 'video' : 'voice'} call</p>
        </div>
        <div className="call-controls">
          <div className="ctl-wrap">
            <button className="ctl decline" onClick={decline} aria-label="Decline"><EndCallIcon /></button>
            <span>Decline</span>
          </div>
          <div className="ctl-wrap">
            <button className="ctl accept" onClick={accept} aria-label="Accept">
              {isVideo ? <VideoIcon size={26} /> : <PhoneIcon size={26} />}
            </button>
            <span>Accept</span>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Active / outgoing call ----------
  const statusLine =
    status === 'connected' ? <Timer startedAt={call.startedAt} /> : status === 'ended' ? call.endReason : STATUS_TEXT[status];

  return (
    <div className={`call-screen ${isVideo ? 'video' : 'voice'}`} role="dialog" aria-label="Call">
      {isVideo && <video ref={remoteRef} className={`remote-video ${hasRemoteVideo ? '' : 'hidden'}`} autoPlay playsInline />}
      {!isVideo && <audio ref={audioRef} autoPlay />}
      {!hasRemoteVideo && <Background3D points={140} particles={80} scale={0.4} offsetY={-0.12} opacity={0.6} />}

      {!hasRemoteVideo && (
        <div className="call-info">
          <div className="orbit3d"><i /><i /><i />
            <div className={status === 'connected' || status === 'ended' ? '' : 'pulse-ring'}>
              <Avatar user={peer} size={112} />
            </div>
          </div>
          <h2>{peer.name}</h2>
          <p className="call-status">{statusLine}</p>
          <p className="call-kind">{isVideo ? 'Chat Net video call' : 'Chat Net voice call'} · end-to-end over WebRTC</p>
        </div>
      )}

      {hasRemoteVideo && (
        <div className="video-top">
          <strong>{peer.name}</strong>
          <span>{statusLine}</span>
        </div>
      )}

      {isVideo && localStream && (
        <video ref={localRef} className={`local-video ${cameraOff ? 'off' : ''}`} autoPlay playsInline muted />
      )}

      <div className="call-controls">
        {status !== 'ended' && (
          <>
            {isVideo && (
              <button className={`ctl ${cameraOff ? 'on' : ''}`} onClick={toggleCamera} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
                {cameraOff ? <VideoOffIcon /> : <VideoIcon />}
              </button>
            )}
            <button className={`ctl ${muted ? 'on' : ''}`} onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}>
              {muted ? <MicOffIcon /> : <MicIcon />}
            </button>
          </>
        )}
        <button className="ctl decline" onClick={hangup} aria-label="End call"><EndCallIcon /></button>
      </div>
    </div>
  );
}
