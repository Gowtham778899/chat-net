const mongoose = require('mongoose');

// Shared documents. MongoDB documents max out at 16 MB, so files are split into 1 MB chunks (FileChunk).
const storedFileSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, maxlength: 160 },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    chunks: { type: Number, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('StoredFile', storedFileSchema);
