const mongoose = require('mongoose');

// Homework, assignments and exams with a deadline and an optional reminder
const studyTaskSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 120 },
    subject: { type: String, maxlength: 40 },
    kind: { type: String, enum: ['homework', 'assignment', 'exam', 'project', 'other'], default: 'homework' },
    due: { type: Date, required: true },
    remindAt: { type: Date, index: true },
    reminded: { type: Boolean, default: false },
    done: { type: Boolean, default: false },
    doneAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('StudyTask', studyTaskSchema);
