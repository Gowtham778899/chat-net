// Round profile picture. Falls back to a coloured circle with initials when there is no photo.
// Styles: .avatar in styles/components.css
import { useState } from 'react';
import { colorFor, initials } from '../utils';
import { GroupIcon } from './Icons';
import { fileUrl } from '../api';

export default function Avatar({ user, size = 44, online = false }) {
  const [broken, setBroken] = useState(false);
  const photo = user?.avatarUrl && !broken;
  return (
    <div className={`avatar ${photo ? 'has-photo' : ''}`} style={{ width: size, height: size, background: user?.avatarColor || colorFor(user?._id), fontSize: size * 0.38 }}>
      {photo ? (
        <img src={fileUrl(user.avatarUrl)} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : user?.isGroup ? (
        <GroupIcon size={size * 0.5} />
      ) : (
        initials(user?.name)
      )}
      {online && <span className="online-dot" />}
    </div>
  );
}
