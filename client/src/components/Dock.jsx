// Tab bar of the sidebar: a column on the left on computers, a bar at the bottom on phones.
// Styles: .dock in styles/layout.css
import { NewChatIcon, PhoneIcon, StatusIcon, UserIcon } from './Icons';

// Video-camera icon for the Meet tab
const MeetIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="6" width="13" height="12" rx="3" /><path d="m15.5 10.5 6-3.5v10l-6-3.5" />
  </svg>
);

const ITEMS = [
  { id: 'new', label: 'New chat', Icon: NewChatIcon },
  { id: 'status', label: 'Status', Icon: StatusIcon },
  { id: 'calls', label: 'Calls', Icon: PhoneIcon },
  { id: 'meet', label: 'Meet', Icon: MeetIcon },
  { id: 'profile', label: 'Profile', Icon: UserIcon },
];

// Tab bar: New chat, Status, Calls, Meet, Profile.
// Tapping the active item again goes back to the chat list.
export default function Dock({ view, onChange, missed = 0, helpDot = false, statusDot = false }) {
  return (
    <nav className="dock" aria-label="Main">
      {ITEMS.map(({ id, label, Icon }) => (
        <button
          key={id}
          className={`dock-item dock-${id} ${view === id ? 'active' : ''}`}
          onClick={() => onChange(view === id ? 'chats' : id)}
          aria-label={label}
          aria-pressed={view === id}
          title={label}
        >
          <span className="dock-icon">
            <Icon size={22} />
            {id === 'calls' && missed > 0 && <span className="dock-badge">{missed > 9 ? '9+' : missed}</span>}
            {id === 'status' && statusDot && <span className="dock-dot" aria-label="New status" />}
            {id === 'profile' && helpDot && <span className="dock-dot" aria-label="New reply from support" />}
          </span>
          <span className="dock-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}
