const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

// A quiz + flashcard set made by the AI from notes, a chat, a photo or a PDF
const studySetSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 100 },
    subject: { type: String, maxlength: 40 },
    source: { type: String, enum: ['text', 'chat', 'photo', 'pdf', 'lecture', 'copy'], default: 'text' },
    questions: [{ _id: false, q: String, options: [String], answer: Number, explain: String }],
    cards: [{ _id: false, front: String, back: String }],
    best: { score: Number, total: Number, at: Date },
    copiedFrom: { type: ObjectId, ref: 'StudySet' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('StudySet', studySetSchema);
