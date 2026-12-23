const mongoose = require('mongoose');

// Messages waiting for a Developer-API bot that uses getUpdates (no webhook). Kept 24 hours.
const botUpdateSchema = new mongoose.Schema({
  bot: { type: mongoose.Schema.Types.ObjectId, ref: 'Bot', required: true },
  updateId: { type: Number, required: true },
  data: { type: Object, required: true },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 },
});
botUpdateSchema.index({ bot: 1, updateId: 1 });

module.exports = mongoose.model('BotUpdate', botUpdateSchema);
