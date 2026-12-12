// Face ID / passkey settings: the "relying party" is the website itself.
// The browser only lets a passkey work on the exact site it was made for.
function rpFor(req) {
  const host = String(req.get('host') || 'localhost').split(':')[0];
  // In development the app runs on :5173 (Vite) while the API is :3001, so trust the Origin header there
  const originHeader = req.get('origin');
  const origin = originHeader && new URL(originHeader).hostname === host ? originHeader : `${req.protocol}://${req.get('host')}`;
  return { rpID: host, origin };
}

function deviceNameFrom(ua = '') {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android phone';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux computer';
  return 'This device';
}

module.exports = { rpFor, deviceNameFrom };
