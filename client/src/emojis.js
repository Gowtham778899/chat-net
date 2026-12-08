// Emoji picker data. Emojis are plain text, so they work everywhere with no images.
const cat = (id, icon, name, list) => ({ id, icon, name, emojis: list.split(' ').filter(Boolean) });

export const EMOJI_CATEGORIES = [
  cat('smileys', '😀', 'Smileys',
    '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖'),
  cat('gestures', '👍', 'People',
    '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 💪 🦾 👀 👁️ 🧠 🫶 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🙋 🙆 🙅 🤷 🤦 💁 🙇 🧑‍💻 🧑‍🎓 🧑‍🍳 🕺 💃 🏃 🚶'),
  cat('love', '❤️', 'Hearts',
    '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ❤️‍🔥 💋 💌 💐 🌹 🥀 🌷 💍 💯 💢 💥 💫 💦 💨 🕳️ 💬 💭 💤'),
  cat('animals', '🐶', 'Animals',
    '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐗 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🐙 🦑 🐠 🐟 🐬 🐳 🦈 🐊 🐅 🐆 🦓 🐘 🦒 🐪 🐫 🦘 🐄 🐎 🐖 🐑 🐐 🐕 🐈 🌵 🌲 🌴 🌱 🍀 🍁 🍂 🌸 🌻 🌞 🌙 ⭐ 🌈 ☁️ ⛄ 🔥 🌊'),
  cat('food', '🍕', 'Food',
    '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🌽 🥕 🧄 🧅 🥔 🍞 🧀 🥚 🍳 🥞 🥓 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🌯 🥗 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍚 🍙 🍘 🍥 🍦 🍧 🍨 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 🍯 ☕ 🍵 🧃 🥤 🧋 🍺 🍻 🥂'),
  cat('activity', '⚽', 'Activities',
    '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🏏 🏑 🥊 🥋 ⛳ 🏹 🎣 🤿 🛹 ⛸️ 🎿 🏆 🥇 🥈 🥉 🏅 🎖️ 🎗️ 🎫 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎲 🎯 🎳 🎮 🕹️ 🧩 🎉 🎊 🎈 🎁 🎀 🪅'),
  cat('travel', '🚗', 'Travel',
    '🚗 🚕 🚙 🚌 🏎️ 🚓 🚑 🚒 🚚 🚜 🛵 🏍️ 🚲 🛴 🚨 🚆 🚇 🚊 ✈️ 🛫 🛬 🚀 🛸 🚁 ⛵ 🚤 🛳️ 🚢 ⚓ ⛽ 🚦 🗺️ 🗽 🗼 🏰 🏯 🏟️ 🎡 🎢 🎠 ⛲ 🏖️ 🏝️ 🏜️ 🌋 ⛰️ 🏔️ 🏕️ 🏠 🏡 🏢 🏫 🏥 🏦 🏨 🕌 🛕 ⛪ 🌅 🌄 🌃 🌉 🌌'),
  cat('objects', '💡', 'Objects',
    '⌚ 📱 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💾 💿 📷 📸 📹 🎥 📞 ☎️ 📺 📻 ⏰ ⏳ 🔋 🔌 💡 🔦 🕯️ 💸 💵 💰 💳 💎 🔧 🔨 🛠️ 🔑 🗝️ 🔒 🔓 🚪 🛏️ 🛋️ 🧸 🎁 ✉️ 📦 📝 📚 📖 🔖 📎 ✂️ 📌 📍 🖊️ ✏️ 🔍 🔬 🔭 💊 💉 🩺 🧪 ✅ ❌ ❓ ❗ ⚠️ 🔔 🎵 🆗 🆒 🆕 🔝'),
];

// Is the message only emojis (1–3)? Then show it big, like WhatsApp.
const EMOJI_RE = /\p{Extended_Pictographic}/u;
export function bigEmojiCount(text) {
  if (!text || text.length > 40) return 0;
  const segs = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.replace(/\s+/g, ''))].map((s) => s.segment);
  if (segs.length === 0 || segs.length > 3) return 0;
  return segs.every((g) => EMOJI_RE.test(g)) ? segs.length : 0;
}

const RECENT_KEY = 'chatnet_recent_emojis';
export function getRecentEmojis() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY)) || [];
  } catch {
    return [];
  }
}
export function addRecentEmoji(e) {
  try {
    const list = [e, ...getRecentEmojis().filter((x) => x !== e)].slice(0, 24);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* storage not available */
  }
}
