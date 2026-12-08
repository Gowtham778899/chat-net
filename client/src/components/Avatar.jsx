import { initials } from '../utils';

export default function Avatar({ user, size = 44, online = false }) {
  return (
    <div className="avatar" style={{ width: size, height: size, background: user?.avatarColor || '#64748b', fontSize: size * 0.38 }}>
      {initials(user?.name)}
      {online && <span className="online-dot" />}
    </div>
  );
}
