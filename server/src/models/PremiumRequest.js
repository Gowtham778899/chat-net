const mongoose = require('mongoose');

// A student asks for Premium (payments come later; an admin approves by hand)
const premiumRequestSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: String, enum: ['monthly', 'yearly'], required: true },
    reference: { type: String, maxlength: 80 }, // e.g. a UPI transaction ID, if they paid by hand
    note: { type: String, maxlength: 300 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
    decidedBy: String,
    decidedAt: Date,
    reply: { type: String, maxlength: 300 }, // shown to the student
  },
  { timestamps: true }
);

module.exports = mongoose.model('PremiumRequest', premiumRequestSchema);
