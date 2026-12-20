// Six boxes for typing a one-time email code (paste supported). Styles: styles/auth.css
import { useEffect, useRef } from 'react';

// Six boxes for a 6-digit code. Typing moves to the next box; pasting a code fills all of them.
export default function OtpInput({ value, onChange, onComplete, disabled }) {
  const refs = useRef([]);
  // value keeps 6 positions; an empty box is a space, so digits never shift around
  const digits = Array.from({ length: 6 }, (_, i) => (value[i] && value[i] !== ' ' ? value[i] : ''));
  const emit = (arr) => {
    const v = arr.map((d) => d || ' ').join('').replace(/\s+$/, '');
    onChange(v);
    if (/^\d{6}$/.test(v)) onComplete?.(v);
  };

  // Focus the first box at the start, and again whenever the code is cleared (e.g. after a wrong code)
  useEffect(() => {
    if (!value) refs.current[0]?.focus();
  }, [value]);

  const setAt = (i, d) => {
    const next = digits.slice();
    next[i] = d;
    emit(next);
  };

  const handleChange = (i, e) => {
    const raw = e.target.value.replace(/\D/g, '');
    if (!raw) return setAt(i, '');
    if (raw.length > 1) return fill(raw, i);
    setAt(i, raw);
    if (i < 5) refs.current[i + 1]?.focus();
  };

  const fill = (raw, from = 0) => {
    const next = digits.slice();
    for (let k = 0; k < raw.length && from + k < 6; k++) next[from + k] = raw[k];
    emit(next);
    refs.current[Math.min(5, from + raw.length)]?.focus();
  };

  const handleKey = (i, e) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      e.preventDefault();
      setAt(i - 1, '');
      refs.current[i - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
  };

  return (
    <div className="otp-boxes" onPaste={(e) => { e.preventDefault(); fill(e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)); }}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          value={d}
          onChange={(e) => handleChange(i, e)}
          onKeyDown={(e) => handleKey(i, e)}
          onFocus={(e) => e.target.select()}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          className={d ? 'filled' : ''}
        />
      ))}
    </div>
  );
}
