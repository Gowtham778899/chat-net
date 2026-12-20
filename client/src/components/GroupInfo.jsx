// Group info panel: name, photo, description, members, admin actions, leave group.
// Styles: styles/panels.css
import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import PhotoCropper from './PhotoCropper';
import { api } from '../api';
import { BackIcon, CheckIcon, CloseIcon, EditIcon, SearchIcon } from './Icons';

// Search people and tick them (used to create groups and add members)
export function PeoplePicker({ exclude = [], selected, onToggle, online = {} }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(q)}`)
        .then((d) => alive && setUsers(d.users))
        .catch(() => alive && setUsers([]))
        .finally(() => alive && setLoading(false));
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  const shown = users.filter((u) => !exclude.includes(u._id));
  return (
    <>
      {selected.length > 0 && (
        <div className="picked">
          {selected.map((u) => (
            <button key={u._id} className="picked-chip" onClick={() => onToggle(u)} aria-label={`Remove ${u.name}`}>
              <Avatar user={u} size={28} /> {u.name.split(' ')[0]} <CloseIcon size={14} />
            </button>
          ))}
        </div>
      )}
      <div className="search-bar">
        <SearchIcon />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or username" />
      </div>
      <div className="list picker-list">
        {!loading && shown.length === 0 && <p className="empty-note">{q ? 'No one found with that name.' : 'No one to add yet.'}</p>}
        {shown.map((u) => {
          const on = selected.some((x) => x._id === u._id);
          return (
            <button key={u._id} className={`row pick-row ${on ? 'on' : ''}`} onClick={() => onToggle(u)}>
              <Avatar user={u} online={online[u._id] ?? u.online} />
              <div className="row-body">
                <div className="row-top"><span className="row-name">{u.name}</span></div>
                <div className="row-bottom"><span className="row-preview">@{u.username}{u.about ? ` · ${u.about}` : ''}</span></div>
              </div>
              <span className="pick-box" aria-hidden="true">{on && <CheckIcon size={16} />}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

// Sidebar flow: pick people → name the group
export function NewGroupPanel({ onClose, onCreated, online }) {
  const [step, setStep] = useState(1);
  const [sel, setSel] = useState([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = (u) => setSel((s) => (s.some((x) => x._id === u._id) ? s.filter((x) => x._id !== u._id) : [...s, u]));
  const create = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const d = await api('/groups', { method: 'POST', body: { name, members: sel.map((u) => u._id) } });
      onCreated(d.group);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={step === 1 ? onClose : () => setStep(1)} aria-label="Back"><BackIcon /></button>
        <h2>{step === 1 ? 'New group' : 'Name your group'}<small className="panel-sub">{step === 1 ? (sel.length ? `${sel.length} selected` : 'Add people') : `${sel.length + 1} people`}</small></h2>
      </div>
      {step === 1 ? (
        <>
          <PeoplePicker selected={sel} onToggle={toggle} online={online} />
          {sel.length > 0 && <button className="fab-next" onClick={() => setStep(2)} aria-label="Next">→</button>}
        </>
      ) : (
        <form className="list group-name-form auth-form" onSubmit={create}>
          <div className="group-name-hero"><Avatar user={{ _id: name || 'g', name: name || 'G', isGroup: true }} size={96} /></div>
          <label>Group name<input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. College friends 🎓" required /></label>
          <div className="picked static">
            {sel.map((u) => <span key={u._id} className="picked-chip"><Avatar user={u} size={28} /> {u.name.split(' ')[0]}</span>)}
          </div>
          {error && <div className="auth-error">{error}</div>}
          <button className="btn-primary" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create group'}</button>
        </form>
      )}
    </div>
  );
}

// Drawer over the chat: group photo, name, members, admin tools, exit
export default function GroupInfo({ group, me, online, onClose, onUpdate, onLeft, onMessage }) {
  const [adding, setAdding] = useState(false);
  const [sel, setSel] = useState([]);
  const [editName, setEditName] = useState(false);
  const [name, setName] = useState(group.name);
  const [about, setAbout] = useState(group.about || '');
  const [editAbout, setEditAbout] = useState(false);
  const [file, setFile] = useState(null);
  const [menuFor, setMenuFor] = useState(null);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const amAdmin = group.admins?.includes(me._id);
  const run = async (fn) => {
    setError('');
    try { const d = await fn(); if (d?.group) onUpdate(d.group); return d; } catch (e) { setError(e.message); }
  };
  const members = [...(group.members || [])].sort((a, b) => (a._id === me._id ? -1 : b._id === me._id ? 1 : (group.admins.includes(b._id) - group.admins.includes(a._id)) || a.name.localeCompare(b.name)));

  if (adding) {
    return (
      <div className="group-info">
        <div className="panel-header">
          <button className="icon-btn light" onClick={() => { setAdding(false); setSel([]); }} aria-label="Back"><BackIcon /></button>
          <h2>Add people<small className="panel-sub">{sel.length ? `${sel.length} selected` : group.name}</small></h2>
        </div>
        <PeoplePicker exclude={group.members.map((u) => u._id)} selected={sel} online={online}
          onToggle={(u) => setSel((s) => (s.some((x) => x._id === u._id) ? s.filter((x) => x._id !== u._id) : [...s, u]))} />
        {error && <div className="auth-error acc-pad">{error}</div>}
        {sel.length > 0 && <button className="fab-next" aria-label="Add" onClick={async () => { const d = await run(() => api(`/groups/${group._id}/members`, { method: 'POST', body: { userIds: sel.map((u) => u._id) } })); if (d) { setAdding(false); setSel([]); } }}>✓</button>}
      </div>
    );
  }

  return (
    <div className="group-info">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        <h2>Group info</h2>
      </div>
      <div className="list profile account">
        <div className="profile-avatar">
          <div className="avatar-edit">
            <Avatar user={group} size={130} />
            {amAdmin && <button className="avatar-cam" onClick={() => fileRef.current?.click()} aria-label="Change group photo">📷</button>}
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { if (e.target.files[0]) setFile(e.target.files[0]); e.target.value = ''; }} />
        </div>
        <div className="gi-title">
          {editName ? (
            <form onSubmit={async (e) => { e.preventDefault(); const d = await run(() => api(`/groups/${group._id}`, { method: 'PATCH', body: { name } })); if (d) setEditName(false); }}>
              <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              <button className="icon-btn" aria-label="Save"><CheckIcon /></button>
            </form>
          ) : (
            <h3>{group.name}{amAdmin && <button className="icon-btn" onClick={() => setEditName(true)} aria-label="Edit group name"><EditIcon size={16} /></button>}</h3>
          )}
          <p>Group · {group.members.length} {group.members.length === 1 ? 'person' : 'people'}</p>
        </div>

        <div className="acc-card">
          {editAbout ? (
            <form className="gi-about-form" onSubmit={async (e) => { e.preventDefault(); const d = await run(() => api(`/groups/${group._id}`, { method: 'PATCH', body: { about } })); if (d) setEditAbout(false); }}>
              <textarea autoFocus value={about} maxLength={300} rows={3} onChange={(e) => setAbout(e.target.value)} placeholder="What's this group about?" />
              <button className="acc-btn">Save</button>
            </form>
          ) : (
            <div className="gi-about">
              <span>{group.about || (amAdmin ? 'Add a group description' : 'No description')}</span>
              {amAdmin && <button className="icon-btn" onClick={() => setEditAbout(true)} aria-label="Edit description"><EditIcon size={16} /></button>}
            </div>
          )}
        </div>

        {amAdmin && (
          <div className="acc-card gi-settings">
            <label className="acc-toggle">
              <span><strong>Only admins can send messages</strong><small>Turn on for announcements.</small></span>
              <input type="checkbox" checked={!!group.onlyAdminsSend} onChange={(e) => run(() => api(`/groups/${group._id}`, { method: 'PATCH', body: { onlyAdminsSend: e.target.checked } }))} />
              <i aria-hidden="true" />
            </label>
          </div>
        )}

        {error && <div className="auth-error acc-pad">{error}</div>}

        <h3 className="acc-h">{group.members.length} members</h3>
        <div className="acc-card gi-members">
          {amAdmin && <button className="gi-add" onClick={() => setAdding(true)}><span className="gi-add-ic">+</span> Add people</button>}
          {members.map((u) => {
            const isAdm = group.admins.includes(u._id);
            const isMe = u._id === me._id;
            return (
              <div key={u._id} className="gi-member">
                <button className="gi-member-main" onClick={() => !isMe && setMenuFor(menuFor === u._id ? null : u._id)} disabled={isMe}>
                  <Avatar user={u} size={40} online={!isMe && online[u._id]} />
                  <span className="acc-row-body"><strong>{isMe ? 'You' : u.name}</strong><small>@{u.username}{u.about ? ` · ${u.about}` : ''}</small></span>
                  {isAdm && <span className="gi-admin">Group admin</span>}
                </button>
                {menuFor === u._id && (
                  <div className="gi-member-menu">
                    <button onClick={() => { setMenuFor(null); onMessage(u); }}>💬 Message {u.name.split(' ')[0]}</button>
                    {amAdmin && (isAdm
                      ? <button onClick={() => { setMenuFor(null); run(() => api(`/groups/${group._id}/admins/${u._id}`, { method: 'DELETE' })); }}>Dismiss as admin</button>
                      : <button onClick={() => { setMenuFor(null); run(() => api(`/groups/${group._id}/admins/${u._id}`, { method: 'POST' })); }}>⭐ Make group admin</button>)}
                    {amAdmin && <button className="danger" onClick={() => { setMenuFor(null); if (confirm(`Remove ${u.name} from “${group.name}”?`)) run(() => api(`/groups/${group._id}/members/${u._id}`, { method: 'DELETE' })); }}>Remove from group</button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <button className="profile-logout gi-exit" onClick={async () => {
          if (!confirm(`Exit “${group.name}”? You'll stop getting its messages.`)) return;
          const d = await run(() => api(`/groups/${group._id}/leave`, { method: 'POST' }));
          if (d) onLeft(group._id);
        }}>🚪 Exit group</button>
      </div>
      {file && (
        <PhotoCropper file={file} onCancel={() => setFile(null)} onSave={async (blob) => {
          const form = new FormData();
          form.append('photo', blob, 'group.jpg');
          const d = await run(() => api(`/groups/${group._id}/photo`, { method: 'POST', form }));
          if (d) setFile(null);
        }} />
      )}
    </div>
  );
}
