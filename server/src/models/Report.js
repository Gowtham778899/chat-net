const mongoose = require('mongoose');

// A user reporting another user (optionally a specific message)
const reportSchema = new mongoose.Schema(
  {
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reported: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    message: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
    reason: { type: String, enum: ['spam', 'harassment', 'threats', 'terrorism', 'scam', 'nudity', 'fake', 'other'], required: true },
    details: { type: String, maxlength: 1000 },
    status: { type: String, enum: ['open', 'reviewing', 'resolved', 'dismissed'], default: 'open', index: true },
    resolution: { type: String, maxlength: 500 },
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    aiScan: mongoose.Schema.Types.Mixed, // last AI safety scan (a recommendation only)
  },
  { timestamps: true }
);

module.exports = mongoose.model('Report', reportSchema);
