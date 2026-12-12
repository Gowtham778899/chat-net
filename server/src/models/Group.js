const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    about: { type: String, default: '', maxlength: 300 },
    avatarUrl: String,
    photoKey: String,
    createdBy: { type: ObjectId, ref: 'User' },
    members: [{ type: ObjectId, ref: 'User', index: true }],
    admins: [{ type: ObjectId, ref: 'User' }],
    onlyAdminsSend: { type: Boolean, default: false },
    // When each member last read the group (for unread counts)
    reads: [{ _id: false, user: { type: ObjectId, ref: 'User' }, at: Date }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Group', groupSchema);
