// QR codes:
//  - My QR code (Profile): others scan it to open a chat with me (chatnet.co.in/u/<username>)
//  - Scanner: reads profile codes, meeting links and computer-login codes
//  - Log in with QR (login page) and Approve login (phone). Server: routes/qrLogin.js
// Styles: styles/extras.css (.qr-*)
import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import Avatar from './Avatar';
import { api, setToken } from '../api';

export function QrImage({ text, size = 240, alt = 'QR code' }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    import('qrcode').then((QR) => QR.toDataURL(text, { margin: 1, width: size * 2, errorCorrectionLevel: 'M', color: { dark: '#1c1b29', light: '#ffffff' } }))
      .then((u) => alive && setUrl(u)).catch(() => {});
    return () => { alive = false; };
  }, [text, size]);
  return url ? <img className="qr-img" src={url} width={size} height={size} alt={alt} /> : <div className="qr-img qr-wait" style={{ width: size, height: size }} />;
}

// What a scanned code means for Chat Net
export function readCode(text) {
  const t = String(text || '').trim();
  let u = null;
  try { u = new URL(t); } catch { /* not a link */ }
  if (u && (u.host === location.host || /(^|\.)chatnet\.co\.in$/.test(u.hostname) || u.hostname.endsWith('.onrender.com'))) {
    let m = u.pathname.match(/^\/u\/([a-z0-9_.]{3,20})\/?$/i);
    if (m) return { type: 'user', username: m[1].toLowerCase() };
    m = u.pathname.match(/^\/qr\/([A-Za-z0-9_-]{20,40})\/?$/);
    if (m) return { type: 'qr', id: m[1] };
    m = u.pathname.match(/^\/meet\/([a-z0-9-]{6,20})\/?$/i);
    if (m) return { type: 'meet', code: m[1].toLowerCase() };
  }
  if (u && /^https?:$/.test(u.protocol)) return { type: 'link', url: u.href };
  return { type: 'text', text: t };
}

// ---------- My QR code ----------
export function MyQrDialog({ me, onClose, onScan }) {
  const link = `${location.origin}/u/${me.username}`;
  const [copied, setCopied] = useState(false);
  const download = async () => {
    const QR = await import('qrcode');
    const a = document.createElement('a');
    a.href = await QR.toDataURL(link, { margin: 2, width: 800, color: { dark: '#1c1b29', light: '#ffffff' } });
    a.download = `chatnet-${me.username}.png`;
    a.click();
  };
  return (
    <Modal title="My QR code" onClose={onClose} className="x-dialog qr-dialog">
      <div className="qr-card">
        <Avatar user={me} size={56} />
        <b>{me.name}</b>
        <small>@{me.username}</small>
        <QrImage text={link} size={220} alt={`QR code for @${me.username}`} />
        <p className="x-note small">Friends scan this with their phone camera or in Chat Net to start a chat with you.</p>
      </div>
      <div className="qr-actions">
        {navigator.share && <button className="btn-primary light small" onClick={() => navigator.share({ title: 'Chat with me on Chat Net', text: `Chat with me on Chat Net: @${me.username}`, url: link }).catch(() => {})}>Share</button>}
        <button className="btn-primary light small" onClick={() => navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? 'Copied ✓' : 'Copy link'}</button>
        <button className="btn-primary light small" onClick={download}>Save image</button>
        <button className="btn-primary small" onClick={onScan}>📷 Scan a code</button>
      </div>
    </Modal>
  );
}

// ---------- Scanner (camera, or a photo of a code) ----------
export function QrScanner({ title = 'Scan a QR code', hint, onResult, onClose }) {
  const video = useRef(null);
  const canvas = useRef(null);
  const [error, setError] = useState('');
  const done = useRef(false);
  const fileRef = useRef(null);
  const cb = useRef(onResult);
  cb.current = onResult;

  const decode = async (img, w, h) => {
    const c = canvas.current;
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const jsQR = (await import('jsqr')).default;
    const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
    return found?.data || null;
  };
  useEffect(() => {
    let stream = null;
    let timer = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play().catch(() => {});
        timer = setInterval(async () => {
          const v = video.current;
          if (done.current || !v || v.readyState < 2) return;
          const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
          const text = await decode(v, Math.round(v.videoWidth * scale), Math.round(v.videoHeight * scale)).catch(() => null);
          if (text && !done.current) { done.current = true; cb.current(text); }
        }, 300);
      } catch (e) {
        setError(e.name === 'NotAllowedError' ? 'Allow the camera to scan, or pick a photo of the code below.' : 'No camera found. Pick a photo of the code instead.');
      }
    })();
    return () => { clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  const fromPhoto = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const scale = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
      const text = await decode(bmp, Math.round(bmp.width * scale), Math.round(bmp.height * scale));
      if (text) { done.current = true; cb.current(text); } else setError('No QR code found in that photo.');
    } catch { setError('Couldn’t read that photo.'); }
  };

  return (
    <Modal title={title} onClose={onClose} className="x-dialog qr-scan">
      <div className="qr-viewfinder">
        <video ref={video} playsInline muted />
        <span className="qr-frame" aria-hidden="true" />
      </div>
      <canvas ref={canvas} hidden />
      {hint && <p className="x-note small">{hint}</p>}
      {error && <p className="x-warn">{error}</p>}
      <button className="btn-primary light small" onClick={() => fileRef.current?.click()}>Pick a photo of a code</button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={fromPhoto} />
    </Modal>
  );
}

// ---------- Login page: Log in with QR ----------
export function QrLoginBox({ onAuth, onCancel }) {
  const [sess, setSess] = useState(null); // { id, poll, link, expiresAt }
  const [state, setState] = useState('loading'); // loading | waiting | expired | denied | error
  const [error, setError] = useState('');
  const make = async () => {
    setState('loading');
    try { const d = await api('/qr-login', { method: 'POST' }); setSess(d); setState('waiting'); }
    catch (e) { setError(e.message); setState('error'); }
  };
  useEffect(() => { make(); }, []);
  useEffect(() => {
    if (state !== 'waiting' || !sess) return undefined;
    const t = setInterval(async () => {
      try {
        const d = await api(`/qr-login/${sess.id}/status?poll=${encodeURIComponent(sess.poll)}`);
        if (d.status === 'approved') { clearInterval(t); setToken(d.token); onAuth(d.user); }
        else if (d.status === 'expired') { clearInterval(t); make(); } // a fresh code, automatically
        else if (d.status === 'denied') { clearInterval(t); setState('denied'); }
      } catch { /* try again next tick */ }
    }, 2000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, sess]);
  return (
    <div className="qr-login">
      <h2>Log in with your phone</h2>
      <div className="qr-login-code">
        {state === 'waiting' && sess ? <QrImage text={sess.link} size={210} alt="Login QR code" /> : <div className="qr-img qr-wait" style={{ width: 210, height: 210 }} />}
      </div>
      {state === 'denied' && <p className="auth-error">The login was declined on the phone. <button type="button" className="link-btn" onClick={make}>Make a new code</button></p>}
      {state === 'error' && <p className="auth-error">{error}</p>}
      <ol className="qr-steps">
        <li>Open Chat Net on your phone (already logged in)</li>
        <li>Go to <b>Profile → Link a device</b>, or point your phone camera at this code</li>
        <li>Check it says this computer, then tap <b>Approve</b></li>
      </ol>
      <p className="field-hint">The code refreshes every 2 minutes and works once.</p>
      <button type="button" className="btn-primary light" onClick={onCancel}>Log in with password instead</button>
    </div>
  );
}

// ---------- Phone: approve a computer login ----------
export function QrApproveDialog({ id, onClose, notify }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/qr-login/${id}`).then(setInfo).catch((e) => setError(e.message)); }, [id]);
  const act = async (ok) => {
    setBusy(true);
    try {
      await api(`/qr-login/${id}/${ok ? 'approve' : 'deny'}`, { method: 'POST' });
      notify(ok ? `✅ Logged in on ${info.device}` : 'Login declined');
      onClose();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Log in on another device?" onClose={onClose} className="x-dialog qr-approve">
      {error ? <p className="x-warn">{error}</p> : !info ? <p className="x-note">Checking the code…</p> : (
        <>
          <div className="x-hero">💻</div>
          <p className="qr-device"><b>{info.device}</b><small>is asking to log in to your Chat Net account</small></p>
          <p className="x-warn">Only approve if <b>you</b> are logging in on that computer right now. Never approve a code someone sent you: they would get into your account.</p>
          <div className="qr-actions">
            <button className="btn-primary light" disabled={busy} onClick={() => act(false)}>Decline</button>
            <button className="btn-primary" disabled={busy} onClick={() => act(true)}>Approve</button>
          </div>
        </>
      )}
    </Modal>
  );
}
