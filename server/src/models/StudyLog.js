const mongoose = require('mongoose');

// Minutes studied per user per day (from the focus timer and study rooms) → streaks
const studyLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  day: { type: String, required: true }, // YYYY-MM-DD, India time
  minutes: { type: Number, default: 0 },
});
studyLogSchema.index({ user: 1, day: 1 }, { unique: true });

module.exports = mongoose.model('StudyLog', studyLogSchema);
