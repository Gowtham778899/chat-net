const express = require('express');
const VoiceNote = require('../models/VoiceNote');

// Plays voice messages. The long random key in the URL is what protects them
// (an <audio> tag can't send our login token).
const router = express.Router();

router.get('/voice/:key', async (req, res) => {
  if (!/^[a-f0-9]{36}$/.test(req.params.key)) return res.sendStatus(404);
  const note = await VoiceNote.findOne({ key: req.params.key });
  if (!note) return res.sendStatus(404);

  const buf = note.data;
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
});

module.exports = router;
