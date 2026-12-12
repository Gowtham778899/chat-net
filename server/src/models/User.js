const mongoose = require('mongoose');

const COLORS = ['#e17055', '#0984e3', '#6c5ce7', '#00b894', '#fdcb6e', '#e84393', '#16a085', '#d35400'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9_.]{3,20}$/,
    },
    passwordHash: { type: String }, // empty for Google-only accounts
    googleId: { type: String, unique: true, sparse: true },
    email: { type: String, lowercase: true, trim: true, index: true, sparse: true },
    emailVerified: { type: Boolean, default: false },
    avatarUrl: { type: String },
    about: { type: String, default: 'Hey there! I am using Chat Net.', maxlength: 140 },
    avatarColor: {
      type: String,
      default: () => COLORS[Math.floor(Math.random() * COLORS.length)],
    },
    lastSeen: { type: Date, default: Date.now },
    // Admin controls
    banned: { type: Boolean, default: false },
    bannedReason: { type: String, maxlength: 300 },
    bannedAt: { type: Date },
    mutedUntil: { type: Date },
    tokenVersion: { type: Number, default: 0 }, // bump to log the user out everywhere
    lastLoginAt: { type: Date },
    lastIp: { type: String },
  },
  { timestamps: true }
);

userSchema.methods.toPublic = function () {
  return {
    _id: this._id.toString(),
    name: this.name,
    username: this.username,
    about: this.about,
    avatarColor: this.avatarColor,
    avatarUrl: this.avatarUrl || undefined,
    lastSeen: this.lastSeen,
  };
};

module.exports = mongoose.model('User', userSchema);
