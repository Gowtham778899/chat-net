// @mentions in group messages: "@priya" tags that member, "@everyone" (group admins only)
// tags the whole group. Tagged people get a notification even if they muted the group.
const User = require('./models/User');

const NAME = /(^|[^\w@.])@([a-z0-9_.]{3,20})\b/gi;

async function mentionsIn(text, group, sender) {
  if (!text || !group) return [];
  const names = new Set();
  for (const m of String(text).matchAll(NAME)) names.add(m[2].toLowerCase().replace(/\.+$/, ''));
  if (!names.size) return [];
  const members = group.members.map(String).filter((id) => id !== String(sender));
  if ((names.has('everyone') || names.has('all')) && group.admins.map(String).includes(String(sender))) return members.slice(0, 1000);
  const found = await User.find({ _id: { $in: members }, username: { $in: [...names].slice(0, 50) } }).select('_id').lean();
  return found.map((u) => String(u._id));
}

module.exports = { mentionsIn };
