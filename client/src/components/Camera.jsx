// Full-screen camera to take a photo and send it (normal or view-once). Styles: styles/chat-attachments.css
import { ModeChips } from './ViewOnce';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { shrinkImage } from '../utils';
import { CloseIcon, FlipIcon, GalleryIcon, SendIcon } from './Icons';

// Full-screen camera: take a photo (front or back), or pick one from the gallery,
// then add a caption and send. `withCaption={false}` shows "Use photo" instead.
export default function Camera({ onClose, onDone, title = 'Camera', withCaption = true, sendLabel = 'Send', modes = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileRef = useRef(null);
  const [facing, setFacing] = useState('environment');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [canFlip, setCanFlip] = useState(false);
  const [shot, setShot] = useState(null); // { file, url }
  const [caption, setCaption] = useState('');
  const [mode, setMode] = useState(''); // '' | once | 5 | 10 (only when `modes` is on)
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(false);

  const stop = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };

  const start = useCallback(async (mode) => {
    stop();
    setReady(false);
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser can’t open the camera. You can still pick a photo from your gallery.'); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      streamRef.current = s;
      if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
      setReady(true);
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      setCanFlip(cams.length > 1);
    } catch (e) {
      setError(e.name === 'NotAllowedError' ? 'Camera permission was blocked. Allow the camera in your browser settings, or pick a photo from your gallery.'
        : e.name === 'NotFoundError' ? 'No camera found on this device. You can pick a photo from your gallery.'
        : 'Couldn’t open the camera. It may be in use by another app.');
    }
  }, []);

  useEffect(() => { if (!shot) start(facing); return stop; }, [facing, shot, start]);
  useEffect(() => () => shot && URL.revokeObjectURL(shot.url), [shot]);

  const capture = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 180);
    const max = 1600;
    const scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const ctx = c.getContext('2d');
    if (facing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); } // selfie: save as you saw it
    ctx.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((blob) => {
      if (!blob) return;
      stop();
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      setShot({ file, url: URL.createObjectURL(file) });
    }, 'image/jpeg', 0.86);
  };

  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) return alert('Please pick a photo.');
    const small = await shrinkImage(f);
    stop();
    setShot({ file: small, url: URL.createObjectURL(small) });
  };

  const send = async () => {
    setBusy(true);
    try { await onDone(shot.file, mode ? '' : caption.trim(), mode); }
    catch (err) { alert(err.message || 'Couldn’t send the photo'); setBusy(false); }
  };

  return createPortal(
    <div className="cam" role="dialog" aria-label={title}>
      <div className="cam-top">
        <button className="cam-btn" onClick={() => { stop(); onClose(); }} aria-label="Close camera"><CloseIcon size={22} /></button>
        <span className="cam-title">{shot ? 'Preview' : title}</span>
        <span style={{ width: 44 }} />
      </div>

      {shot ? (
        <>
          <img className="cam-preview" src={shot.url} alt="Your photo" />
          <div className="cam-bottom">
            {modes && <ModeChips mode={mode} onChange={setMode} />}
            {withCaption && !mode ? (
              <div className="cam-caption">
                <input value={caption} maxLength={700} autoFocus onChange={(e) => setCaption(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && send()} placeholder="Add a caption…" />
                <button className="cam-send" onClick={send} disabled={busy} aria-label={sendLabel}><SendIcon /></button>
              </div>
            ) : mode ? (
              <button className="btn-primary cam-use" onClick={send} disabled={busy}>{busy ? 'Sending…' : `Send (${mode === 'once' ? 'view once' : `${mode} sec`})`}</button>
            ) : (
              <button className="btn-primary cam-use" onClick={send} disabled={busy}>{busy ? 'Saving…' : sendLabel}</button>
            )}
            <button className="cam-retake" onClick={() => { setShot(null); setCaption(''); setBusy(false); }} disabled={busy}>↺ Retake</button>
          </div>
        </>
      ) : (
        <>
          <div className="cam-stage">
            <video ref={videoRef} className={`cam-video ${facing === 'user' ? 'mirror' : ''} ${ready ? 'on' : ''}`} playsInline muted autoPlay />
            {!ready && !error && <div className="cam-msg">Opening camera…</div>}
            {error && (
              <div className="cam-msg">
                <p>{error}</p>
                <button className="btn-primary small" onClick={() => fileRef.current?.click()}>Choose from gallery</button>
              </div>
            )}
            {flash && <div className="cam-flash" />}
          </div>
          <div className="cam-controls">
            <button className="cam-btn" onClick={() => fileRef.current?.click()} aria-label="Pick from gallery"><GalleryIcon /></button>
            <button className="cam-shutter" onClick={capture} disabled={!ready} aria-label="Take photo"><span /></button>
            <button className="cam-btn" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} disabled={!canFlip || !ready} aria-label="Switch camera"><FlipIcon /></button>
          </div>
        </>
      )}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
    </div>,
    document.body
  );
}
