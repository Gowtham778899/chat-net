// Bottom tab bar of the sidebar. Styles: .dock in styles/layout.css
import { NewChatIcon, PhoneIcon, StatusIcon, UserIcon } from './Icons';

const StudyIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6.5 12 3l9 3.5-9 3.5-9-3.5Z" /><path d="M7 8.6V14c0 1.6 2.2 3 5 3s5-1.4 5-3V8.6" /><path d="M21 6.5V12" />
  </svg>
);

const ITEMS = [
  { id: 'new', label: 'New chat', Icon: NewChatIcon },
  { id: 'status', label: 'Status', Icon: StatusIcon },
  { id: 'calls', label: 'Calls', Icon: PhoneIcon },
  { id: 'study', label: 'Study', Icon: StudyIcon },
  { id: 'profile', label: 'Profile', Icon: UserIcon },
];

// Tab bar at the bottom of the sidebar: New chat, Status, Calls, Study, Profile.
// Tapping the active item again goes back to the chat list.
export default function Dock({ view, onChange, missed = 0, helpDot = false, statusDot = false }) {
  return (
    <nav className="dock" aria-label="Main">
      {ITEMS.map(({ id, label, Icon }) => (
        <button
          key={id}
          className={`dock-item ${view === id ? 'active' : ''}`}
          onClick={() => onChange(view === id ? 'chats' : id)}
          aria-label={label}
          aria-pressed={view === id}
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
