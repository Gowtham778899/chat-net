import { useState } from 'react';
import { adminApi } from './adminApi';
import Avatar from '../components/Avatar';

export const Badge = ({ tone = 'grey', children }) => <span className={`adm-badge ${tone}`}>{children}</span>;

export const KIND_TONE = { terror: 'red', violence: 'red', scam: 'orange', spam: 'orange', abuse: 'yellow', adult: 'yellow' };
export const SEV_TONE = { high: 'red', medium: 'orange', low: 'grey' };
export const STATUS_TONE = { open: 'orange', reviewing: 'blue', pending: 'blue', resolved: 'green', reviewed: 'green', closed: 'grey', dismissed: 'grey' };

export function UserChip({ user, onOpen, sub }) {
  if (!user) return <span className="adm-muted">Deleted user</span>;
  return (
    <button type="button" className="adm-userchip" onClick={() => onOpen?.(user._id)}>
      <Avatar user={user} size={32} online={user.online} />
      <span><strong>{user.name}</strong><small>@{user.username}{sub ? ` · ${sub}` : ''}</small></span>
      {user.banned && <Badge tone="red">Banned</Badge>}
      {user.mutedUntil && <Badge tone="orange">Muted</Badge>}
    </button>
  );
}

export function Stat({ label, value, tone, onClick, hint }) {
  return (
    <button type="button" className={`adm-stat ${tone || ''}`} onClick={onClick} disabled={!onClick}>
      <span>{label}</span><strong>{value ?? '—'}</strong>{hint && <small>{hint}</small>}
    </button>
  );
}

export function Bars({ data, field, label, color = '#8b97ff', format = (v) => v }) {
  const max = Math.max(1, ...data.map((d) => d[field]));
  return (
    <div className="adm-chart">
      <div className="adm-chart-head"><span>{label}</span><strong>{format(data.reduce((s, d) => s + d[field], 0))}</strong></div>
      <div className="adm-bars">
        {data.map((d) => (
          <div key={d.day} className="adm-bar" title={`${d.day}: ${format(d[field])}`}>
            <i style={{ height: `${(d[field] / max) * 100}%`, background: color }} />
            <small>{d.day.slice(8)}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Pager({ page, total, limit, onPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="adm-pager">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Prev</button>
      <span>Page {page} of {pages}</span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>Next ›</button>
    </div>
  );
}

export const Empty = ({ children }) => <div className="adm-empty">{children}</div>;


// ---------- AI safety review (advice only: a person decides) ----------
const RISK_TONE = { none: 'green', low: 'blue', medium: 'orange', high: 'red' };
const ACTION_TEXT = { dismiss: 'Nothing to do (dismiss)', warn: 'Warn the user', mute: 'Mute the user', remove_message: 'Remove the message(s)', ban: 'Ban the account', escalate: 'Escalate: possible danger to someone' };

export function AiScanCard({ body, initial, onOpenMessage, toast }) {
  const [scan, setScan] = useState(initial || null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { const d = await adminApi('/ai-scan', { method: 'POST', body }); setScan(d.scan); }
    catch (e) { toast?.(e.message, 'error'); }
    finally { setBusy(false); }
  };
  return (
    <div className="adm-aiscan">
      <div className="adm-actions row">
        <button onClick={run} disabled={busy}>{busy ? 'Reviewing…' : scan ? '🤖 Review again' : '🤖 AI review'}</button>
        <small className="adm-muted">Sends the last 60 text messages of this chat to the AI. Advice only.</small>
      </div>
      {scan && (
        <div className={`adm-aibox risk-${scan.risk}`}>
          <div className="adm-flag-top">
            <Badge tone={RISK_TONE[scan.risk]}>{scan.risk === 'none' ? 'No risk found' : `${scan.risk} risk`}</Badge>
            {(scan.categories || []).map((c) => <Badge key={c} tone="orange">{c}</Badge>)}
            <span className="adm-muted adm-right">{scan.source === 'rules' ? 'Keyword check (no AI)' : 'AI'} · {scan.confidence} confidence · {scan.count} messages</span>
          </div>
          <p>{scan.summary}</p>
          {(scan.evidence || []).length > 0 && (
            <ul className="adm-evidence">
              {scan.evidence.map((e, i) => (
                <li key={i}>
                  <blockquote>“{e.snippet}”</blockquote>
                  <small className="adm-muted">{e.from} · {e.why}</small>
                  {onOpenMessage && <button className="adm-linkbtn" onClick={() => onOpenMessage(e.messageId)}>Open in chat</button>}
                </li>
              ))}
            </ul>
          )}
          <p className="adm-suggest">AI suggests: <strong>{ACTION_TEXT[scan.suggestedAction] || scan.suggestedAction}</strong> <span className="adm-muted">— you decide.</span></p>
        </div>
      )}
    </div>
  );
}
