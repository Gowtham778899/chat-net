// Profile tab: your photo, name, about, username, settings menu, log out.
// Styles: styles/panels.css
import { useEffect, useRef, useState } from 'react';
import PhotoCropper from './PhotoCropper';
import Camera from './Camera';
import { BlockedPanel, PrivacyPanel, SecurityPanel } from './AccountPanels';
import { FocusPanel, MoodPanel, SecretChatsPanel } from './VibePanels';
import { moodLine, whenText } from '../utils';
import InstallApp from './InstallApp';
import { MyQrDialog, QrScanner } from './QrCode';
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

export default function ProfilePanel({ me, conversations = [], initialSub, onClose, onUserUpdate, onLogout, onSupport, onStarred, getSocketId }) {
  const [sub, setSub] = useState(initialSub || null); // privacy | blocked | security …
  const [qr, setQr] = useState(null); // 'mine' | 'scan' | 'link'
  useEffect(() => { if (initialSub) setSub(initialSub); }, [initialSub]);
  const [file, setFile] = useState(null);
  const [menu, setMenu] = useState(false);
  const [camera, setCamera] = useState(false);
  const [photoErr, setPhotoErr] = useState('');
  const fileRef = useRef(null);

  const update = async (body) => {
    const { user } = await api('/users/me', { method: 'PATCH', body });
    onUserUpdate?.({ ...me, ...user, privacy: me.privacy, blocked: me.blocked, email: me.email, hasPassword: me.hasPassword });
  };
  const uploadPhoto = async (blob) => {
    setPhotoErr('');
    try {
      const form = new FormData();
      form.append('photo', blob, 'photo.jpg');
      const d = await api('/account/photo', { method: 'POST', form });
      onUserUpdate?.(d.user);
      setFile(null);
    } catch (e) { setPhotoErr(e.message); }
  };
  const removePhoto = async () => {
    setMenu(false);
    try { const d = await api('/account/photo', { method: 'DELETE' }); onUserUpdate?.(d.user); } catch (e) { setPhotoErr(e.message); }
  };

  const common = { me, onBack: () => setSub(null), onUserUpdate };
  if (sub === 'focus') return <FocusPanel {...common} conversations={conversations} />;
  if (sub === 'mood') return <MoodPanel {...common} />;
  if (sub === 'secret') return <SecretChatsPanel {...common} conversations={conversations} />;
  if (sub === 'privacy') return <PrivacyPanel {...common} />;
  if (sub === 'blocked') return <BlockedPanel {...common} />;
  if (sub === 'security') return <SecurityPanel {...common} getSocketId={getSocketId} />;

  const Row = ({ icon, title, hint, onClick, danger }) => (
    <button className={`acc-menu-row ${danger ? 'danger' : ''}`} onClick={onClick}>
      <span className="acc-menu-ic" aria-hidden="true">{icon}</span>
      <span className="acc-menu-txt"><strong>{title}</strong>{hint && <small>{hint}</small>}</span>
      {!danger && <span className="acc-chev" aria-hidden="true">›</span>}
    </button>
  );

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Profile</h2>
      </div>
      <div className="list profile">
        <div className="profile-avatar">
          <div className="avatar-edit">
            <Avatar user={me} size={150} />
            <button className="avatar-cam" onClick={() => setMenu((m) => !m)} aria-label="Change profile photo">📷</button>
            {menu && (
              <div className="avatar-menu">
                <button onClick={() => { setMenu(false); setCamera(true); }}>📷 Take photo</button>
                <button onClick={() => { setMenu(false); fileRef.current?.click(); }}>🖼️ {me.avatarUrl ? 'Choose new photo' : 'Choose from gallery'}</button>
                {me.avatarUrl && <button className="danger" onClick={removePhoto}>Remove photo</button>}
              </div>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { if (e.target.files[0]) setFile(e.target.files[0]); e.target.value = ''; }} />
        </div>
        {photoErr && <div className="auth-error acc-pad">{photoErr}</div>}
        <EditableField label="Your name" value={me.name} maxLength={40} onSave={(name) => {
          if (!name) throw new Error('Name can’t be empty');
          return update({ name });
        }} />
        <EditableField label="About" value={me.about || ''} maxLength={140} onSave={(about) => update({ about })} />
        <div className="profile-field">
          <label>Username</label>
          <div className="profile-value"><span>@{me.username}</span></div>
        </div>

        <div className="acc-menu">
          <Row icon="🎯" title="Focus mode" hint={me.focus ? `On until ${whenText(me.focus.until)}` : 'Mute everyone except chosen people'} onClick={() => setSub('focus')} />
          <Row icon="😊" title="Mood & vibe" hint={moodLine(me) || 'Busy, gaming, chilling… + now playing'} onClick={() => setSub('mood')} />
          <Row icon="🔐" title="Secret chats" hint={me.hasChatPin ? `${me.lockedChats?.length || 0} locked` : 'Lock chats with a PIN'} onClick={() => setSub('secret')} />
          <Row icon="🔒" title="Privacy" hint={`${me.privacy?.hideLastSeen ? 'Last seen hidden' : 'Last seen visible'} · ${me.privacy?.readReceipts === false ? 'blue ticks off' : 'blue ticks on'}`} onClick={() => setSub('privacy')} />
          <Row icon="🚫" title="Blocked contacts" hint={me.blocked?.length ? `${me.blocked.length} blocked` : 'None'} onClick={() => setSub('blocked')} />
          <Row icon="🛡️" title="Security" hint="Password and logged-in devices" onClick={() => setSub('security')} />
          <Row icon="⭐" title="Starred messages" hint="Messages you saved" onClick={onStarred} />
          <Row icon="🛟" title="Help & support" hint="Raise a concern with the Chat Net team" onClick={onSupport} />
          <Row icon="📱" title="My QR code" hint="Let friends scan it to chat with you" onClick={() => setQr('mine')} />
          <Row icon="💻" title="Link a device" hint="Log in on a computer by scanning its QR code" onClick={() => setQr('link')} />
          {qr === 'mine' && <MyQrDialog me={me} onClose={() => setQr(null)} onScan={() => setQr('scan')} />}
          {(qr === 'scan' || qr === 'link') && (
            <QrScanner
              title={qr === 'link' ? 'Link a device' : 'Scan a QR code'}
              hint={qr === 'link' ? 'On the computer, open chatnet.co.in, tap “Log in with a QR code”, and point your camera at the code.' : 'Scan a friend’s Chat Net code, a meeting code, or a computer login code.'}
              onClose={() => setQr(null)}
              onResult={(text) => { setQr(null); window.dispatchEvent(new CustomEvent('chatnet:qr', { detail: text })); }}
            />
          )}
          <Row icon="🤖" title="Make a bot" hint="Create your own chat bots (opens Chat Net Bots)" onClick={() => window.open('/bots', '_blank')} />
          <InstallApp Row={Row} />
        </div>
        <button className="profile-logout" onClick={onLogout}><LogoutIcon /> Log out</button>
      </div>
      {camera && <Camera title="Profile photo" withCaption={false} sendLabel="Use photo" onClose={() => setCamera(false)} onDone={async (f) => { setCamera(false); setFile(f); }} />}
      {file && <PhotoCropper file={file} onCancel={() => setFile(null)} onSave={uploadPhoto} />}
    </div>
  );
}
