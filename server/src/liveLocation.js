// Live location: only the latest point is stored, and it is wiped when sharing ends.
const { emitTo, sid } = require('./chat');

const publicLocation = (m) => {
  const l = m.location || {};
  return { lat: l.ended ? undefined : l.lat, lng: l.ended ? undefined : l.lng, accuracy: l.ended ? undefined : l.accuracy, startedAt: l.startedAt, expiresAt: l.expiresAt, updatedAt: l.updatedAt, ended: !!l.ended };
};
const patchFor = (m) => ({ _id: sid(m._id), from: sid(m.from), to: sid(m.to), group: sid(m.group), location: publicLocation(m) });

async function endLocation(io, m) {
  if (m.location?.ended) return;
  m.location.ended = true;
  m.location.lat = undefined; m.location.lng = undefined; m.location.accuracy = undefined;
  m.markModified && m.markModified('location');
  await m.save();
  emitTo(io, m, 'message:patch', patchFor(m));
}

module.exports = { publicLocation, patchFor, endLocation };
