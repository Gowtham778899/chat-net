// One-time database clean-ups. Each step runs once: when it finishes, its id is
// saved in the "migrations" collection and it is skipped on every later start.
const mongoose = require('mongoose');

const STEPS = [
  {
    // December 2026: the Study tab and Chat Net Premium were removed from the app.
    // Delete everything they stored, as the owner asked.
    id: '2026-12-remove-study-and-premium',
    async run(db) {
      // Whole collections that only Study / Premium used
      const gone = ['studysets', 'studytasks', 'studylogs', 'lecturenotes', 'premiumrequests'];
      const existing = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
      for (const name of gone) if (existing.includes(name)) await db.dropCollection(name);
      // Quiz and study-room cards inside chats
      const msgs = await db.collection('messages').deleteMany({ type: { $in: ['studyset', 'room'] } });
      // Premium plan, daily study counters and colour theme on every user
      const users = await db.collection('users').updateMany({}, { $unset: { premium: '', usage: '', theme: '' } });
      return `dropped ${gone.filter((n) => existing.includes(n)).join(', ') || 'nothing'}; ${msgs.deletedCount} study messages deleted; ${users.modifiedCount} users cleaned`;
    },
  },
];

async function runMigrations() {
  const db = mongoose.connection.db;
  const done = db.collection('migrations');
  for (const step of STEPS) {
    if (await done.findOne({ _id: step.id })) continue;
    try {
      const result = await step.run(db);
      await done.insertOne({ _id: step.id, at: new Date(), result });
      console.log(`🧹 Migration ${step.id}: ${result}`);
    } catch (err) {
      // Not saved as done, so it tries again on the next start
      console.error(`Migration ${step.id} failed:`, err.message);
    }
  }
}

module.exports = { runMigrations };
