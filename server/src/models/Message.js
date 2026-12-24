const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

const sub = (def) => new mongoose.Schema(def, { _id: false });
const viewOnceSchema = sub({
  seconds: Number, // 0 = open once, otherwise it disappears after this many seconds
  key: String,
  openedBy: [{ type: ObjectId, ref: 'User' }],
  expired: { type: Boolean, default: false },
});
const pollSchema = sub({
  question: String,
  multi: Boolean,
  options: [{ _id: false, text: String, votes: [{ type: ObjectId, ref: 'User' }] }],
});
const todoSchema = sub({
  title: String,
  items: [{ _id: false, text: String, done: { type: Boolean, default: false }, by: { type: ObjectId, ref: 'User' } }],
});
const expenseSchema = sub({
  title: String,
  amount: Number, // in paise (₹1 = 100)
  paidBy: { type: ObjectId, ref: 'User' },
  shares: [{ _id: false, user: { type: ObjectId, ref: 'User' }, amount: Number, paid: { type: Boolean, default: false } }],
});
const locationSchema = sub({
  lat: Number, lng: Number, accuracy: Number,
  startedAt: Date, expiresAt: Date, updatedAt: Date,
  ended: { type: Boolean, default: false },
});

// Documents, meeting invites, voice-note transcripts
const fileSchema = sub({ key: String, name: String, size: Number, mime: String });
const meetSchema = sub({ code: String, title: String, host: { type: ObjectId, ref: 'User' }, startsAt: Date, hasPasscode: Boolean, ended: Boolean });
const transcriptSchema = sub({ text: String, summary: [String], lang: String, at: Date });

const messageSchema = new mongoose.Schema(
  {
    from: { type: ObjectId, ref: 'User', required: true, index: true },
    // A message goes either to one person (`to`) or to a group (`group`)
    to: { type: ObjectId, ref: 'User', index: true, required: function () { return !this.group; } },
    group: { type: ObjectId, ref: 'Group', index: true },
    type: { type: String, enum: ['text', 'image', 'call', 'gif', 'sticker', 'audio', 'system', 'poll', 'todo', 'expense', 'location', 'file', 'meet'], default: 'text' },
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
    // Replying to another message: a small copy so it still shows if the original is deleted
    replyTo: {
      _id: ObjectId,
      from: ObjectId,
      type: { type: String },
      text: String,
    },
    // View-once / timed photo: the picture is kept private and handed out once per person
    viewOnce: { type: viewOnceSchema },
    // Group tools (also work in 1-to-1 chats)
    poll: { type: pollSchema },
    todo: { type: todoSchema },
    expense: { type: expenseSchema },
    // Live location: only the latest point is kept, and it is wiped when sharing ends
    location: { type: locationSchema },
    file: { type: fileSchema },           // shared document
    meet: { type: meetSchema },           // meeting invite card (Meet tab / attach menu)
    transcript: { type: transcriptSchema }, // voice note → text
    auto: { type: Boolean, default: false }, // sent by Focus mode auto-reply
    mentions: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: undefined }, // @username in groups
    expiresAt: { type: Date, index: true }, // disappearing messages (disappear.js)
    // Buttons under a bot's message: tap to send that text, or open a link
    buttons: [{ _id: false, text: { type: String, maxlength: 40 }, url: { type: String, maxlength: 300 } }],
    reactions: [{ _id: false, user: { type: ObjectId, ref: 'User' }, emoji: String }],
    forwarded: { type: Boolean, default: false },
    editedAt: Date,
    deleted: { type: Boolean, default: false }, // "deleted for everyone"
    hiddenFor: [{ type: ObjectId, ref: 'User' }], // "deleted for me"
    starredBy: [{ type: ObjectId, ref: 'User' }],
    // sent = saved on server (1 tick), delivered = reached their device (2 ticks), read = seen (blue ticks)
    status: { type: String, enum: ['sent', 'delivered', 'read'], default: 'sent' },
  },
  { timestamps: true }
);

messageSchema.index({ from: 1, to: 1, createdAt: -1 });
messageSchema.index({ group: 1, createdAt: -1 });

// Disappearing messages: if the chat has a timer, new messages get an expiry date.
// System notices (like "turned on disappearing messages") stay.
messageSchema.pre('save', async function () {
  if (!this.isNew || this.expiresAt || this.type === 'system') return;
  try {
    const { keyFor, secondsFor } = require('../disappear');
    const s = await secondsFor(keyFor(this));
    if (s) this.expiresAt = new Date(Date.now() + s * 1000);
  } catch { /* never block sending */ }
});

module.exports = mongoose.model('Message', messageSchema);
