const mongoose = require('mongoose');

// An admin's Face ID / Touch ID / fingerprint / Windows Hello key (WebAuthn passkey).
// Only the PUBLIC key is stored — the private key never leaves the person's device.
const passkeySchema = new mongoose.Schema(
  {
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
    credentialId: { type: String, required: true, unique: true }, // base64url
    publicKey: { type: String, required: true }, // base64url
    counter: { type: Number, default: 0 },
    transports: [String],
    deviceName: { type: String, maxlength: 60 },
    backedUp: Boolean,
    lastUsedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('AdminPasskey', passkeySchema);
