// Tracks which users are connected right now: userId -> Set of socket ids
const sockets = new Map();

function addSocket(userId, socketId) {
  const id = userId.toString();
  if (!sockets.has(id)) sockets.set(id, new Set());
  const set = sockets.get(id);
  set.add(socketId);
  return set.size === 1; // true if the user just came online
}

function removeSocket(userId, socketId) {
  const id = userId.toString();
  const set = sockets.get(id);
  if (!set) return true;
  set.delete(socketId);
  if (set.size === 0) {
    sockets.delete(id);
    return true; // user just went offline
  }
  return false;
}

function isOnline(userId) {
  return sockets.has(userId.toString());
}

module.exports = { addSocket, removeSocket, isOnline };
