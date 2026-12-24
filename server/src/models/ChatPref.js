const mongoose = require('mongoose');

// My own settings for one chat (only I see these): pinned, muted, archived, wallpaper.
// `chat` is the other person's id, a group id, or 'default' (wallpaper for every chat).
const chatPrefSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    chat: { type: String, required: true },
    pinnedAt: Date,
    mutedUntil: Date,            // year 9999 = muted "always"
    archived: { type: Boolean, default: false },
    wallpaper: String,           // a preset id (client/src/wallpapers.js) or 'photo:<key>'
  },
  { timestamps: true }
);
chatPrefSchema.index({ user: 1, chat: 1 }, { unique: true });

module.exports = mongoose.model('ChatPref', chatPrefSchema);
