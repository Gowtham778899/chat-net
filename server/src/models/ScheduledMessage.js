const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

// A message written now and sent later ("Happy birthday!" at 12:00 am)
const scheduledSchema = new mongoose.Schema(
  {
    from: { type: ObjectId, ref: 'User', required: true, index: true },
    to: { type: ObjectId, ref: 'User' },
    group: { type: ObjectId, ref: 'Group' },
    text: { type: String, required: true, maxlength: 4000 },
    sendAt: { type: Date, required: true, index: true },
    status: { type: String, enum: ['pending', 'sending', 'sent', 'failed', 'cancelled'], default: 'pending', index: true },
    error: String,
    sentAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('ScheduledMessage', scheduledSchema);
