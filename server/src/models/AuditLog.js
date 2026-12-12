const mongoose = require('mongoose');

// Every admin action (including reading a chat) is written here and can't be edited from the admin site.
const auditSchema = new mongoose.Schema(
  {
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    adminEmail: String,
    action: { type: String, required: true },
    targetType: String, // user, message, ticket, report, flag, admin, chat
    targetId: String,
    details: mongoose.Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
auditSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditSchema);
