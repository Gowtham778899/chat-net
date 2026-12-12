const mongoose = require('mongoose');

const ticketSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true }, // empty for guests
    guest: { name: { type: String, maxlength: 60 }, email: { type: String, maxlength: 120, lowercase: true, trim: true } }, // concern sent from the login page
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: ['account', 'bug', 'calls', 'abuse', 'feedback', 'other'], default: 'other' },
    status: { type: String, enum: ['open', 'pending', 'closed'], default: 'open', index: true },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
    messages: [
      {
        from: { type: String, enum: ['user', 'admin'], required: true },
        adminName: String,
        text: { type: String, required: true, maxlength: 4000 },
        at: { type: Date, default: Date.now },
      },
    ],
    unreadForUser: { type: Boolean, default: false },
    lastActivity: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Ticket', ticketSchema);
