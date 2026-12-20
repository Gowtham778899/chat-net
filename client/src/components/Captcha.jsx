// Picture captcha used on login/sign-up (and the admin login). Styles: styles/auth.css
import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { api } from '../api';
import { RefreshIcon } from './Icons';

// Captcha box: a distorted code from the server + a field to type it.
// The parent calls ref.current.refresh() after a failed attempt (each code works once).
const Captcha = forwardRef(function Captcha({ value, onChange, onId }, ref) {
  const [img, setImg] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    onChange('');
    try {
      const { id, svg } = await api('/auth/captcha');
      onId(id);
      setImg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    } catch {
      setError('Could not load the captcha. Tap ↻ to try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({ refresh }), [refresh]);
  useEffect(() => { refresh(); }, [refresh]);

  return (
    <label className="captcha">
      Type the code you see
      <div className="captcha-row">
        <div className={`captcha-img ${loading ? 'loading' : ''}`} aria-label="Captcha code image">
          {img && <img src={img} alt="Captcha code" draggable="false" />}
        </div>
        <button type="button" className="captcha-refresh" onClick={refresh} aria-label="New code" title="New code">
          <RefreshIcon size={18} />
        </button>
      </div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Enter the 5 characters"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck="false"
        maxLength={8}
        required
      />
      {error && <span className="field-hint">{error}</span>}
    </label>
  );
});

export default Captcha;
