import { useState } from 'react';
import { initials } from '../utils';
import { fileUrl } from '../api';

export default function Avatar({ user, size = 44, online = false }) {
  const [broken, setBroken] = useState(false);
  const photo = user?.avatarUrl && !broken;
  return (
    <div className={`avatar ${photo ? 'has-photo' : ''}`} style={{ width: size, height: size, background: user?.avatarColor || '#64748b', fontSize: size * 0.38 }}>
      {photo ? (
        <img src={fileUrl(user.avatarUrl)} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        initials(user?.name)
      )}
      {online && <span className="online-dot" />}
    </div>
  );
}
