const express = require('express');

// GIF search powered by GIPHY. Get a free API key at https://developers.giphy.com
// and put it in server/.env (and Render's environment) as GIPHY_API_KEY.
const router = express.Router();

const cache = new Map(); // url -> { at, data }
const CACHE_MS = 5 * 60 * 1000;

function simplify(item) {
  const img = item.images?.fixed_width || item.images?.fixed_height;
  const small = item.images?.fixed_width_small || img;
  if (!img?.url) return null;
  return {
    id: item.id,
    title: item.title || 'GIF',
    url: img.url,
    width: Number(img.width) || 200,
    height: Number(img.height) || 200,
    preview: small.url,
  };
}

router.get('/', async (req, res) => {
  const key = process.env.GIPHY_API_KEY;
  if (!key) {
    return res.status(503).json({ error: 'GIFs are not set up yet. Add GIPHY_API_KEY to the server settings.', setup: true });
  }

  const q = (req.query.q || '').toString().trim().slice(0, 50);
  const params = new URLSearchParams({ api_key: key, limit: '24', rating: 'pg-13' });
  let url = 'https://api.giphy.com/v1/gifs/trending?' + params;
  if (q) {
    params.set('q', q);
    params.set('lang', 'en');
    url = 'https://api.giphy.com/v1/gifs/search?' + params;
  }

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return res.json(hit.data);

  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`GIPHY responded ${r.status}`);
    const json = await r.json();
    const data = { gifs: (json.data || []).map(simplify).filter(Boolean) };
    cache.set(url, { at: Date.now(), data });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    res.json(data);
  } catch (err) {
    console.error('GIF search failed:', err.message);
    res.status(502).json({ error: 'Could not load GIFs right now' });
  }
});

module.exports = router;
