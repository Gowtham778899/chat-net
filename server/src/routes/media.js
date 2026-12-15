const express = require('express');
const VoiceNote = require('../models/VoiceNote');

// Plays voice messages. The long random key in the URL is what protects them
// (an <audio> tag can't send our login token).
const router = express.Router();

// MongoDB can hand back a Buffer, a BSON Binary ({ buffer }) or plain JSON ({ data: [] })
const toBuffer = (d) => (Buffer.isBuffer(d) ? d : Buffer.isBuffer(d?.buffer) ? d.buffer : d?.buffer ? Buffer.from(d.buffer) : Buffer.from(d?.data || []));

router.get('/voice/:key', async (req, res) => {
  try {
    if (!/^[a-f0-9]{36}$/.test(req.params.key)) return res.sendStatus(404);
    const note = await VoiceNote.findOne({ key: req.params.key }).lean();
    if (!note) return res.sendStatus(404);

    const buf = toBuffer(note.data);
    res.set({ 'Content-Type': note.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=604800' });

    // Safari needs "range" support to play audio
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), buf.length - 1) : buf.length - 1;
      if (start >= buf.length || start > end) return res.status(416).set('Content-Range', `bytes */${buf.length}`).end();
      res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': end - start + 1 });
      return res.end(buf.subarray(start, end + 1));
    }
    res.set('Content-Length', buf.length).end(buf);
  } catch (err) {
    console.error('voice:', err.message);
    if (!res.headersSent) res.sendStatus(500);
  }
});

// Profile photos (public by their long random key, cached)
const Photo = require('../models/Photo');
router.get('/photo/:key', async (req, res) => {
  try {
  if (!/^[a-f0-9]{32}$/.test(req.params.key)) return res.sendStatus(404);
  const p = await Photo.findOne({ key: req.params.key }).lean();
  if (!p || p.private) return res.sendStatus(404);
  const d = p.data;
  const buf = Buffer.isBuffer(d) ? d : d?.buffer ? Buffer.from(d.buffer) : Buffer.from(d?.data || []);
  res.set({ 'Content-Type': p.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': buf.length });
  res.end(buf);
  } catch (err) {
    console.error('photo:', err.message);
    res.sendStatus(500);
  }
});

module.exports = router;
module.exports.toBuffer = toBuffer;
