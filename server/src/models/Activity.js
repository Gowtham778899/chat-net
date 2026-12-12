const mongoose = require('mongoose');

// Seconds each user was online (app open and on screen), per day
const activitySchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  day: { type: String, required: true }, // YYYY-MM-DD (India time)
  seconds: { type: Number, default: 0 },
  sessions: { type: Number, default: 0 },
});
activitySchema.index({ user: 1, day: 1 }, { unique: true });
activitySchema.index({ day: 1 });

module.exports = mongoose.model('Activity', activitySchema);
