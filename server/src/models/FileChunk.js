const mongoose = require('mongoose');

const fileChunkSchema = new mongoose.Schema({
  key: { type: String, required: true },
  n: { type: Number, required: true },
  data: { type: Buffer, required: true },
});
fileChunkSchema.index({ key: 1, n: 1 }, { unique: true });

module.exports = mongoose.model('FileChunk', fileChunkSchema);
