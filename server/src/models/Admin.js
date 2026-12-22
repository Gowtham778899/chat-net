const mongoose = require('mongoose');

// People who can open the admin site. Separate from normal Chat Net accounts.
const adminSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['owner', 'admin', 'moderator'], default: 'moderator' },
    active: { type: Boolean, default: true },
    sessionVersion: { type: Number, default: 0 }, // bump to log this admin out everywhere
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    lastLoginAt: { type: Date },
    lastLoginIp: { type: String },
    mustChangePassword: { type: Boolean, default: false },
    codeAccess: { type: Boolean, default: false }, // can use the Code page (owners always can)
  },
  { timestamps: true }
);

adminSchema.methods.toPublic = function () {
  return {
    _id: this._id.toString(),
    email: this.email,
    name: this.name,
    role: this.role,
    active: this.active,
    lastLoginAt: this.lastLoginAt,
    lastLoginIp: this.lastLoginIp,
    mustChangePassword: this.mustChangePassword,
    codeAccess: this.codeAccess,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Admin', adminSchema);
