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
    passwordHash: { type: String }, // empty for Google-only accounts and bots
    isBot: { type: Boolean, default: false, index: true }, // a Chat Net bot (models/Bot.js); can't log in
    botOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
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
    // Privacy & safety (set by the user)
    privacy: {
      hideLastSeen: { type: Boolean, default: false }, // nobody sees "online" / "last seen"
      readReceipts: { type: Boolean, default: true },   // blue ticks
    },
    blocked: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Mood / vibe shown next to the name
    mood: { emoji: String, text: { type: String, maxlength: 30 }, song: { type: String, maxlength: 60 }, expiresAt: Date, setAt: Date },
    // Focus mode: only chosen people get through
    focus: {
      until: Date,
      allowed: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      reply: { type: String, maxlength: 140 },
      replied: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // already got the auto-reply this session
    },
    // Secret chats: a PIN (stored hashed) and the chats it protects (person or group ids)
    chatLock: {
      pinHash: String,
      chats: [String],
      fails: { type: Number, default: 0 },
      lockedUntil: Date,
    },
    photoKey: { type: String }, // uploaded profile photo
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

const { isOnline } = require('../presence');

// What other people can see about this user (respects "hide last seen")
const moodOf = (u) => (u.mood?.setAt && (!u.mood.expiresAt || u.mood.expiresAt > new Date()) && (u.mood.emoji || u.mood.text || u.mood.song)
  ? { emoji: u.mood.emoji, text: u.mood.text, song: u.mood.song } : undefined);
const focusOn = (u) => !!(u.focus?.until && u.focus.until > new Date());

userSchema.methods.toPublic = function () {
  const hidden = !!this.privacy?.hideLastSeen;
  return {
    mood: moodOf(this),
    focusUntil: focusOn(this) ? this.focus.until : undefined,
    _id: this._id.toString(),
    name: this.name,
    username: this.username,
    about: this.about,
    avatarColor: this.avatarColor,
    avatarUrl: this.avatarUrl || undefined,
    lastSeen: hidden || this.isBot ? null : this.lastSeen,
    presenceHidden: hidden || undefined,
    isBot: this.isBot || undefined,
  };
};

// toPublic + live online status (hidden if the user chose that)
userSchema.methods.toCard = function () {
  return { ...this.toPublic(), online: !this.privacy?.hideLastSeen && isOnline(this._id) };
};

// What I can see about myself
userSchema.methods.toSelf = function () {
  return {
    ...this.toPublic(),
    lastSeen: this.lastSeen,
    email: this.email,
    emailVerified: !!this.emailVerified,
    hasPassword: !!this.passwordHash,
    google: !!this.googleId,
    privacy: { hideLastSeen: !!this.privacy?.hideLastSeen, readReceipts: this.privacy?.readReceipts !== false },
    blocked: (this.blocked || []).map(String),
    focus: focusOn(this) ? { until: this.focus.until, allowed: (this.focus.allowed || []).map(String), reply: this.focus.reply || '' } : null,
    hasChatPin: !!this.chatLock?.pinHash,
    lockedChats: (this.chatLock?.chats || []).map(String),
  };
};

userSchema.statics.focusOn = focusOn;
module.exports = mongoose.model('User', userSchema);
