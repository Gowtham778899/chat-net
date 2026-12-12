import { NewChatIcon, PhoneIcon, UserIcon } from './Icons';

const ITEMS = [
  { id: 'new', label: 'New chat', Icon: NewChatIcon },
  { id: 'calls', label: 'Calls', Icon: PhoneIcon },
  { id: 'profile', label: 'Profile', Icon: UserIcon },
];

// Frosted-glass dock floating at the bottom centre of the chat list.
// Tapping the active item again goes back to the chat list.
export default function Dock({ view, onChange, missed = 0 }) {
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
          </span>
          <span className="dock-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}
