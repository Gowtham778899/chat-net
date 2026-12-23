const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

/*
  A Chat Net bot (made on chatnet.co.in/bots). The bot itself is a User with isBot: true,
  so it works in chats and groups like a person; this holds its settings.

  How it answers (bots/engine.js):
    mode 'nocode' → commands, then keyword replies, then the fallback text
    mode 'ai'     → commands, then keyword replies, then AI using `ai.instructions`
    mode 'api'    → every message is sent to the owner's code (webhook or getUpdates);
                    their code replies through the Bot API (routes/botApi.js)
*/
const sub = (def) => new mongoose.Schema(def, { _id: false });
const buttonSchema = sub({ text: { type: String, maxlength: 40 }, url: { type: String, maxlength: 300 } });

const botSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, unique: true }, // the bot's chat account
    owner: { type: ObjectId, ref: 'User', required: true, index: true },
    mode: { type: String, enum: ['nocode', 'ai', 'api'], default: 'nocode' },
    allowGroups: { type: Boolean, default: true },
    welcome: { type: String, maxlength: 2000, default: '' },   // reply to /start when there's no /start command
    fallback: { type: String, maxlength: 2000, default: '' },  // when nothing matches (nocode)
    commands: [sub({ command: { type: String, maxlength: 32 }, description: { type: String, maxlength: 80 }, reply: { type: String, maxlength: 2000 }, buttons: [buttonSchema] })],
    keywords: [sub({ words: { type: String, maxlength: 200 }, exact: { type: Boolean, default: false }, reply: { type: String, maxlength: 2000 } })],
    ai: sub({ instructions: { type: String, maxlength: 3000, default: '' } }),
    api: sub({
      tokenHash: String,          // sha256 of the secret token (the token is shown once)
      tokenHint: String,          // last 4 characters, to recognise it
      webhookUrl: { type: String, maxlength: 300 },
      webhookSecret: String,      // sent as X-ChatNet-Bot-Secret so their server knows it's us
      lastError: String,
      lastErrorAt: Date,
      updateSeq: { type: Number, default: 0 },
    }),
    stats: sub({ messagesIn: { type: Number, default: 0 }, messagesOut: { type: Number, default: 0 } }),
    disabled: { type: Boolean, default: false }, // switched off by an admin
    disabledReason: { type: String, maxlength: 300 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Bot', botSchema);
