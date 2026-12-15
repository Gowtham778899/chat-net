const mongoose = require('mongoose');

// Automatic warning raised by the moderation engine. A human admin always decides what happens.
const flagSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group' },
    message: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
    kind: { type: String, enum: ['terror', 'violence', 'scam', 'abuse', 'adult', 'spam'], required: true },
    severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    reason: String,
    snippet: { type: String, maxlength: 300 },
    status: { type: String, enum: ['open', 'reviewed', 'dismissed'], default: 'open', index: true },
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    note: { type: String, maxlength: 500 },
    aiScan: mongoose.Schema.Types.Mixed, // last AI safety scan (a recommendation only)
  },
  { timestamps: true }
);
flagSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Flag', flagSchema);
