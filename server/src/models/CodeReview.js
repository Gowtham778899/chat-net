const mongoose = require('mongoose');

// A code change sent for review from the admin panel's Code page.
// Each one is a branch + pull request on GitHub; this keeps who sent it,
// its status and the review notes, so developers never need GitHub access.
const codeReviewSchema = new mongoose.Schema(
  {
    number: { type: Number, required: true, unique: true }, // GitHub pull request number
    branch: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    authorName: String,
    authorEmail: String,
    files: [String], // paths changed (latest submission)
    status: { type: String, enum: ['open', 'merged', 'rejected', 'withdrawn'], default: 'open' },
    notes: [{ byName: String, byRole: String, text: String, at: { type: Date, default: Date.now } }],
    closedBy: String,
    closedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('CodeReview', codeReviewSchema);
