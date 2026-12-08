const express = require('express');

/*
  ICE servers for calls.
  STUN lets two browsers find each other. TURN *relays* the call when a direct
  connection is blocked (very common on mobile data and office/college Wi-Fi).

  Set ONE of these in server/.env (and in Render → Environment):

  A) Metered (https://www.metered.ca/tools/openrelay/)
     METERED_APP=yourappname           (the part before .metered.live)
     METERED_API_KEY=xxxxxxxx          (the credential's API key)

  B) Cloudflare Realtime TURN (https://dash.cloudflare.com → Realtime → TURN)
     CF_TURN_KEY_ID=xxxxxxxx
     CF_TURN_API_TOKEN=xxxxxxxx

  C) Any TURN server
     TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
     TURN_USERNAME=user
     TURN_CREDENTIAL=pass
*/

const router = express.Router();

const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
let cache = { at: 0, servers: null, ttl: 0 };

// Browsers block port 53, so drop those URLs
const usable = (servers) =>
  servers
    .map((s) => {
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => u && !/:53(\?|$)/.test(u));
      return urls.length ? { ...s, urls } : null;
    })
    .filter(Boolean);

async function loadTurn() {
  const env = process.env;

  if (env.METERED_APP && env.METERED_API_KEY) {
    const r = await fetch(
      `https://${encodeURIComponent(env.METERED_APP)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_API_KEY)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!r.ok) throw new Error(`Metered responded ${r.status}`);
    return { servers: await r.json(), ttl: 60 * 60 * 1000, provider: 'metered' };
  }

  if (env.CF_TURN_KEY_ID && env.CF_TURN_API_TOKEN) {
    const r = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!r.ok) throw new Error(`Cloudflare responded ${r.status}`);
    const json = await r.json();
    const servers = Array.isArray(json.iceServers) ? json.iceServers : [json.iceServers];
    return { servers, ttl: 12 * 60 * 60 * 1000, provider: 'cloudflare' };
  }

  if (env.TURN_URLS) {
    return {
      servers: [{ urls: env.TURN_URLS.split(',').map((u) => u.trim()), username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL }],
      ttl: 24 * 60 * 60 * 1000,
      provider: 'static',
    };
  }

  return { servers: [], ttl: 5 * 60 * 1000, provider: 'none' };
}

router.get('/', async (req, res) => {
  try {
    if (!cache.servers || Date.now() - cache.at > cache.ttl) {
      const { servers, ttl, provider } = await loadTurn();
      cache = { at: Date.now(), servers: usable(servers), ttl, provider };
    }
    res.json({ iceServers: [...STUN, ...cache.servers], turn: cache.servers.length > 0 });
  } catch (err) {
    console.error('Could not load TURN servers:', err.message);
    res.json({ iceServers: STUN, turn: false });
  }
});

module.exports = router;
