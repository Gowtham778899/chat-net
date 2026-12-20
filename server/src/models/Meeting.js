const mongoose = require('mongoose');

// Meetings for the admin team: schedule, live video room, notes and action items.
const actionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 300 },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    due: { type: Date },
    done: { type: Boolean, default: false },
    doneAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  },
  { timestamps: true }
);

const meetingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    agenda: { type: String, trim: true, maxlength: 4000, default: '' },
    startsAt: { type: Date, required: true },
    durationMin: { type: Number, min: 5, max: 480, default: 30 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
    attendees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Admin' }],
    status: { type: String, enum: ['scheduled', 'ended', 'cancelled'], default: 'scheduled' },
    notes: { type: String, maxlength: 20000, default: '' },
    notesUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    notesUpdatedAt: { type: Date },
    actions: [actionSchema],
    startedAt: { type: Date }, // first time someone joined the room
    endedAt: { type: Date },
    reminderSent: { type: Boolean, default: false },
  },
  { timestamps: true }
);
meetingSchema.index({ startsAt: 1 });
meetingSchema.index({ attendees: 1, startsAt: -1 });

module.exports = mongoose.model('Meeting', meetingSchema);
