const mongoose = require('mongoose');

// One-time codes for sign up and password reset. MongoDB deletes them automatically when they expire.
const otpSchema = new mongoose.Schema(
  {
    purpose: { type: String, enum: ['signup', 'reset', 'admin'], required: true },
    email: { type: String, lowercase: true, trim: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    sends: { type: Number, default: 1 },
    lastSentAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    payload: { type: mongoose.Schema.Types.Mixed }, // signup: pending account; reset: { userId }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Otp', otpSchema);
