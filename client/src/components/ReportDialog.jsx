// Report a person or message: pick a reason, add details, send to the moderators.
// Styles: styles/chat-attachments.css
import { useState } from 'react';
import { api } from '../api';
import { CloseIcon } from './Icons';

const REASONS = [
  ['spam', 'Spam or unwanted messages'],
  ['harassment', 'Harassment or bullying'],
  ['threats', 'Threats or violence'],
  ['terrorism', 'Terrorism or extremism'],
  ['scam', 'Scam or fraud (asking for money, OTP…)'],
  ['nudity', 'Nudity or sexual content'],
  ['fake', 'Fake account / pretending to be someone'],
  ['other', 'Something else'],
];

// Report a user to the Chat Net team. They are not told who reported them.
export default function ReportDialog({ user, onClose }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!reason) return setError('Please pick a reason.');
    setBusy(true); setError('');
    try { await api('/support/reports', { method: 'POST', body: { userId: user._id, reason, details } }); setDone(true); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-label={`Report ${user.name}`} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-x" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        {done ? (
          <div className="modal-done">
            <div className="otp-icon">✅</div>
            <h2>Thanks for reporting</h2>
            <p className="otp-sub">Our team will review it. {user.name} won’t be told who reported them.</p>
            <button className="btn-primary" onClick={onClose}>Done</button>
          </div>
        ) : (
          <form onSubmit={submit} className="auth-form">
            <h2 className="modal-title">Report {user.name}</h2>
            <p className="otp-sub">Our team will look at this chat. {user.name} won’t know you reported them.</p>
            <div className="report-reasons">
              {REASONS.map(([v, l]) => (
                <label key={v} className={`report-reason ${reason === v ? 'on' : ''}`}>
                  <input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} />{l}
                </label>
              ))}
            </div>
            <label>Anything else? (optional)<textarea rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What happened?" /></label>
            {error && <div className="auth-error">{error}</div>}
            <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
