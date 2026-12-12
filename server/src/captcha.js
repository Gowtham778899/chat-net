const crypto = require('crypto');
const svgCaptcha = require('svg-captcha');

/*
  Simple built-in captcha for log in / sign up.
  - The server draws a distorted code as an image (letters are drawn as shapes, not text).
  - The answer is kept in memory for 5 minutes and can be used only once.
  - Wrong or old answers → the app shows a fresh captcha.
*/

const TTL = 5 * 60 * 1000;
const store = new Map(); // id -> { answer, expires }

function cleanup() {
  const now = Date.now();
  for (const [id, c] of store) if (c.expires < now) store.delete(id);
}
setInterval(cleanup, 60 * 1000).unref();

function createCaptcha() {
  if (store.size > 20000) cleanup();
  const c = svgCaptcha.create({
    size: 5,
    ignoreChars: '0oO1iIlLsS5zZ2', // skip characters people mix up
    noise: 3,
    color: true,
    background: '#ffffff00',
    width: 170,
    height: 56,
    fontSize: 54,
  });
  // Recolour to match the app: light letters and soft lines on the dark glass card
  const palette = ['#ffffff', '#f0c38e', '#f1aa9b', '#e9e4ff', '#ffd9b0'];
  let i = 0;
  const svg = c.data
    .replace(/<path fill="[^"]*"/g, () => `<path fill="${palette[i++ % palette.length]}"`)
    .replace(/<path d="([^"]*)" stroke="[^"]*" fill="none"/g, (m, d) => `<path d="${d}" stroke="rgba(240,195,142,.55)" stroke-width="1.6" fill="none"`)
    .replace(/<rect[^>]*\/>/, '');
  const id = crypto.randomBytes(16).toString('hex');
  store.set(id, { answer: c.text.toLowerCase(), expires: Date.now() + TTL });
  return { id, svg };
}

// Returns null if OK, or an error message. Each captcha works only once.
function checkCaptcha(id, answer) {
  if (!id || !answer) return 'Please type the captcha code.';
  const c = typeof id === 'string' ? store.get(id) : null;
  if (c) store.delete(id);
  if (!c || c.expires < Date.now()) return 'The captcha expired. Please type the new code.';
  if ((answer || '').toString().trim().toLowerCase().replace(/\s+/g, '') !== c.answer)
    return 'Wrong captcha code. Please try the new one.';
  return null;
}

module.exports = { createCaptcha, checkCaptcha };
