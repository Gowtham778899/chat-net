const mongoose = require('mongoose');

// Profile photos, stored in MongoDB so they survive Render restarts (~30-60 KB each)
const photoSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    mime: { type: String, required: true },
    data: { type: Buffer, required: true },
    expiresAt: Date, // status photos disappear with the status
    private: { type: Boolean, default: false }, // view-once photos: never served by the public photo link
    kind: String, // 'wallpaper' for chat wallpapers (tidied up when no chat uses them)
  },
  { timestamps: true }
);

photoSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Photo', photoSchema);
