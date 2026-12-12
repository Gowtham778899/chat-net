const mongoose = require('mongoose');

// Voice message audio, stored in MongoDB so it survives server restarts
// (Render's free plan wipes files on disk). A voice note is ~100 KB per minute.
const voiceNoteSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // random, used in the URL
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    mime: { type: String, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('VoiceNote', voiceNoteSchema);
