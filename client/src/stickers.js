// Chat Net's own sticker pack: a big emoji with a bold label on a colourful 3D badge.
// `id` is what gets saved in the message, so don't rename ids once people use them.
export const STICKERS = [
  { id: 'hi', emoji: '👋', label: 'Hi!', from: '#22d3ee', to: '#0ea5e9' },
  { id: 'lol', emoji: '🤣', label: 'LOL', from: '#facc15', to: '#f97316' },
  { id: 'love', emoji: '😍', label: 'Love it', from: '#fb7185', to: '#e11d48' },
  { id: 'ok', emoji: '👍', label: 'Okay!', from: '#4ade80', to: '#16a34a' },
  { id: 'thanks', emoji: '🙏', label: 'Thank you', from: '#a78bfa', to: '#7c3aed' },
  { id: 'congrats', emoji: '🥳', label: 'Congrats!', from: '#f472b6', to: '#a855f7' },
  { id: 'morning', emoji: '☀️', label: 'Good morning', from: '#fde047', to: '#f59e0b' },
  { id: 'night', emoji: '😴', label: 'Good night', from: '#818cf8', to: '#1e3a8a' },
  { id: 'omw', emoji: '🏃', label: 'On my way', from: '#2dd4bf', to: '#0f766e' },
  { id: 'hmm', emoji: '🤔', label: 'Hmm…', from: '#fbbf24', to: '#b45309' },
  { id: 'missyou', emoji: '🥺', label: 'Miss you', from: '#93c5fd', to: '#3b82f6' },
  { id: 'angry', emoji: '😤', label: 'Grrr', from: '#f87171', to: '#b91c1c' },
  { id: 'cool', emoji: '😎', label: 'Chill', from: '#38bdf8', to: '#0369a1' },
  { id: 'fire', emoji: '🔥', label: 'Lit!', from: '#fb923c', to: '#dc2626' },
  { id: 'coffee', emoji: '☕', label: 'Coffee?', from: '#d6a77a', to: '#78350f' },
  { id: 'wow', emoji: '🤯', label: 'Wow!', from: '#f0abfc', to: '#c026d3' },
  { id: 'hug', emoji: '🤗', label: 'Hugs', from: '#fda4af', to: '#f43f5e' },
  { id: 'bye', emoji: '✌️', label: 'Bye!', from: '#5eead4', to: '#0d9488' },
  { id: 'sorry', emoji: '😔', label: 'Sorry', from: '#cbd5e1', to: '#64748b' },
  { id: 'party', emoji: '🎉', label: 'Party!', from: '#fcd34d', to: '#ec4899' },
];

export const stickerById = (id) => STICKERS.find((s) => s.id === id);
