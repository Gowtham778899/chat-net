// 'Sign in with Google' button (Google Identity Services). Styles: styles/auth.css
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

let scriptPromise = null;
const loadScript = () =>
  (scriptPromise ||= new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { scriptPromise = null; reject(new Error('Could not load Google sign-in')); };
    document.head.appendChild(s);
  }));

// "Continue with Google" button (Google Identity Services).
// Hidden automatically if the server has no GOOGLE_CLIENT_ID.
export default function GoogleButton({ onCredential, disabled }) {
  const holder = useRef(null);
  const [clientId, setClientId] = useState(undefined);
  const [error, setError] = useState('');
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    api('/auth/config').then((d) => setClientId(d.googleClientId)).catch(() => setClientId(null));
  }, []);

  useEffect(() => {
    if (!clientId) return;
    let alive = true;
    loadScript()
      .then(() => {
        if (!alive || !holder.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (res) => res.credential && cb.current(res.credential),
          ux_mode: 'popup',
          use_fedcm_for_prompt: true,
        });
        const width = Math.min(360, Math.max(220, Math.floor(holder.current.parentElement.getBoundingClientRect().width)));
        window.google.accounts.id.renderButton(holder.current, {
          type: 'standard',
          theme: 'filled_black',
          shape: 'pill',
          size: 'large',
          text: 'continue_with',
          logo_alignment: 'center',
          width,
        });
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [clientId]);

  if (!clientId) return null;
  return (
    <div className={`google-wrap ${disabled ? 'busy' : ''}`}>
      <div className="or-line"><span>or</span></div>
      <div ref={holder} className="google-btn" />
      {error && <div className="auth-error">{error}</div>}
    </div>
  );
}
