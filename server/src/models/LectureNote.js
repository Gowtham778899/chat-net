const mongoose = require('mongoose');

// A lecture recording turned into text + a short summary (the audio itself is not kept)
const lectureNoteSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 100 },
    transcript: { type: String, maxlength: 60000 },
    summary: [String],
    minutes: Number,
  },
  { timestamps: true }
);

module.exports = mongoose.model('LectureNote', lectureNoteSchema);
