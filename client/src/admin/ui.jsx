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

export function Bars({ data, field, label, color = '#f0c38e', format = (v) => v }) {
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
