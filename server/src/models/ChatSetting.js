const mongoose = require('mongoose');

// Settings shared by everyone in a chat. key = 'dm:<idA>:<idB>' (sorted) or 'g:<groupId>'.
const chatSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    disappearSeconds: { type: Number, default: 0 }, // 0 = off (disappear.js)
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ChatSetting', chatSettingSchema);
