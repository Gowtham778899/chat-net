// A Chat Net meeting (the Meet tab). The live room itself (who is in it, chat,
// polls, whiteboard, breakout rooms) lives in memory in meet.js; this keeps
// only what must survive a restart: the code, schedule and settings.
const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const meetSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true }, // "abc-defg-hij", used in the join link
    title: { type: String, default: 'Meeting', maxlength: 100 },
    host: { type: ObjectId, ref: 'User', required: true, index: true },
    cohosts: [{ type: ObjectId, ref: 'User' }],
    invitees: [{ type: ObjectId, ref: 'User', index: true }], // get the 5-minute reminder
    startsAt: { type: Date, index: true },  // empty = instant meeting
    durationMin: { type: Number, default: 60 },
    passcode: { type: String },             // 6 digits, only shown to the host and co-hosts
    waitingRoom: { type: Boolean, default: true },
    cards: [{ type: ObjectId, ref: 'Message' }], // invite cards posted in chats (marked "ended" later)
    reminderSent: { type: Boolean, default: false },
    startedAt: Date,
    endedAt: Date,
    cancelled: { type: Boolean, default: false },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Meet', meetSchema);
