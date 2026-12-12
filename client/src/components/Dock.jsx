import { HelpIcon, NewChatIcon, PhoneIcon, StatusIcon, UserIcon } from './Icons';

const ITEMS = [
  { id: 'new', label: 'New chat', Icon: NewChatIcon },
  { id: 'status', label: 'Status', Icon: StatusIcon },
  { id: 'calls', label: 'Calls', Icon: PhoneIcon },
  { id: 'support', label: 'Help', Icon: HelpIcon },
  { id: 'profile', label: 'Profile', Icon: UserIcon },
];

// Frosted-glass dock floating at the bottom centre of the chat list.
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
            {id === 'support' && helpDot && <span className="dock-dot" aria-label="New reply" />}
          </span>
          <span className="dock-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}
