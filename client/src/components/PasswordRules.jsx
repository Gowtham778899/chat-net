// Live checklist under a new-password box (same rule as the server: server/src/passwordRule.js)
export const passwordChecks = (p = '') => [
  ['8+ characters', p.length >= 8],
  ['A letter', /[A-Za-z]/.test(p)],
  ['A number', /\d/.test(p)],
];
export const passwordOk = (p) => passwordChecks(p).every(([, ok]) => ok);

export default function PasswordRules({ value }) {
  if (!value) return null;
  return (
    <span className="pw-rules" aria-live="polite">
      {passwordChecks(value).map(([label, ok]) => <i key={label} className={ok ? 'ok' : ''}>{ok ? '✓' : '○'} {label}</i>)}
    </span>
  );
}
