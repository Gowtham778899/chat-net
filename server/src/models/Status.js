const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

// A status / story: disappears 24 hours after posting
const statusSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['text', 'image'], required: true },
    text: { type: String, default: '', maxlength: 700 },
    bg: { type: String, default: '#48426d' },
    imageUrl: String,
    photoKey: String,
    viewers: [{ _id: false, user: { type: ObjectId, ref: 'User' }, at: Date, hidden: Boolean }],
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);
statusSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB deletes it after 24h

module.exports = mongoose.model('Status', statusSchema);
