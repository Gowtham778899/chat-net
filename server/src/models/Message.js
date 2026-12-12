const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['text', 'image', 'call', 'gif', 'sticker', 'audio'], default: 'text' },
    text: { type: String, default: '', maxlength: 4000 },
    imageUrl: { type: String }, // photo, or GIF link
    audioUrl: { type: String }, // voice message
    media: { width: Number, height: Number, duration: Number },
    sticker: { type: String },
    removedByAdmin: { type: Boolean, default: false },
    readHidden: { type: Boolean, default: false }, // read, but the reader turned off blue ticks
    call: {
      kind: { type: String, enum: ['voice', 'video'] },
      status: { type: String, enum: ['completed', 'missed', 'declined'] },
      duration: { type: Number, default: 0 }, // seconds
    },
    // sent = saved on server (1 tick), delivered = reached their device (2 ticks), read = seen (blue ticks)
    status: { type: String, enum: ['sent', 'delivered', 'read'], default: 'sent' },
  },
  { timestamps: true }
);

messageSchema.index({ from: 1, to: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);
