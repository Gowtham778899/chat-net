import { useState } from 'react';
import Avatar from './Avatar';
import { api } from '../api';
import { BackIcon, CheckIcon, EditIcon, LogoutIcon } from './Icons';

function EditableField({ label, value, maxLength, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const v = text.trim();
    if (v === value) return setEditing(false);
    setSaving(true);
    setError('');
    try {
      await onSave(v);
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="profile-field">
      <label>{label}</label>
      {editing ? (
        <div className="profile-edit">
          <input
            autoFocus
            value={text}
            maxLength={maxLength}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') { setText(value); setEditing(false); }
            }}
          />
          <span className="profile-count">{maxLength - text.length}</span>
          <button className="icon-btn" onClick={save} disabled={saving} aria-label="Save"><CheckIcon /></button>
        </div>
      ) : (
        <div className="profile-value">
          <span>{value}</span>
          <button className="icon-btn" onClick={() => { setText(value); setEditing(true); }} aria-label={`Edit ${label}`}><EditIcon /></button>
        </div>
      )}
      {error && <small className="field-hint">{error}</small>}
    </div>
  );
}

export default function ProfilePanel({ me, onClose, onUserUpdate, onLogout, onSupport }) {
  const update = async (body) => {
    const { user } = await api('/users/me', { method: 'PATCH', body });
    onUserUpdate?.(user);
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Profile</h2>
      </div>
      <div className="list profile">
        <div className="profile-avatar"><Avatar user={me} size={150} /></div>
        <EditableField label="Your name" value={me.name} maxLength={40} onSave={(name) => {
          if (!name) throw new Error('Name can’t be empty');
          return update({ name });
        }} />
        <p className="profile-note">This is the name your contacts see in Chat Net.</p>
        <EditableField label="About" value={me.about || ''} maxLength={140} onSave={(about) => update({ about })} />
        <div className="profile-field">
          <label>Username</label>
          <div className="profile-value"><span>@{me.username}</span></div>
        </div>
        <button className="profile-support" onClick={onSupport}>🎧 Help &amp; support<span>Report a problem or ask the Chat Net team</span></button>
        <button className="profile-logout" onClick={onLogout}><LogoutIcon /> Log out</button>
      </div>
    </div>
  );
}
