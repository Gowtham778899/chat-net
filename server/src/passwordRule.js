// Password rule for user accounts (sign up, reset, change). Admins have a stricter rule.
const COMMON = new Set(['password1', 'password123', 'passw0rd', 'qwerty123', 'abc12345', 'abcd1234', 'iloveyou1', 'welcome1', 'admin123', 'letmein1', '12345678a', 'a12345678', 'chatnet123']);

function passwordProblem(password, { username, email } = {}) {
  const p = String(password || '');
  if (p.length < 8) return 'Password must be at least 8 characters.';
  if (p.length > 128) return 'Password is too long (128 characters max).';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Password needs at least one letter and one number.';
  if (/^\s|\s$/.test(p)) return 'Password can’t start or end with a space.';
  const low = p.toLowerCase();
  if (COMMON.has(low)) return 'That password is too common. Pick something harder to guess.';
  const u = String(username || '').toLowerCase();
  const e = String(email || '').toLowerCase().split('@')[0];
  if ((u.length >= 3 && low.includes(u)) || (e.length >= 3 && low.includes(e))) return 'Password can’t contain your username or email.';
  return null;
}

module.exports = { passwordProblem };
