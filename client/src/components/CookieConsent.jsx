// Cookie notice shown once per browser; 'Accept' is remembered in localStorage.
// Styles: .cookie-consent in styles/components.css
import { useEffect, useState } from 'react';

const KEY = 'chatnet_cookie_consent';

export default function CookieConsent() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(KEY)) setShow(true);
    } catch {
      // localStorage unavailable (private mode etc.) — don't block the app
    }
  }, []);

  const accept = () => {
    try { localStorage.setItem(KEY, 'accepted'); } catch { /* ignore */ }
    setShow(false);
  };

  if (!show) return null;

  return (
    <div className="cookie-consent" role="dialog" aria-live="polite" aria-label="Cookie notice">
      <p className="cc-text">
        We use cookies to keep you signed in, remember your preferences, and make Chat Net work smoothly.
      </p>
      <button type="button" className="cc-btn" onClick={accept}>Accept</button>
    </div>
  );
}
