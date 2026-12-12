const mongoose = require('mongoose');

// Profile photos, stored in MongoDB so they survive Render restarts (~30-60 KB each)
const photoSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    mime: { type: String, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Photo', photoSchema);
