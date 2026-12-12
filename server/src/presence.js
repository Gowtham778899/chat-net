// Tracks who is connected and who is really "online".
//   connected = has the app open somewhere (messages can be delivered, calls can ring)
//   online    = has the app open AND on screen (tab visible), like WhatsApp
// userId -> Map(socketId -> isActive)
const users = new Map();

function anyActive(sockets) {
  for (const active of sockets.values()) if (active) return true;
  return false;
}

function isConnected(userId) {
  return users.has(userId.toString());
}

function isOnline(userId) {
  const sockets = users.get(userId.toString());
  return !!sockets && anyActive(sockets);
}

// Each function returns the user's online state before and after the change,
// so the caller knows whether to tell everyone.
function addSocket(userId, socketId, active) {
  const id = userId.toString();
  const before = isOnline(id);
  if (!users.has(id)) users.set(id, new Map());
  users.get(id).set(socketId, !!active);
  return { before, after: isOnline(id) };
}

function setActive(userId, socketId, active) {
  const id = userId.toString();
  const before = isOnline(id);
  const sockets = users.get(id);
  if (sockets && sockets.has(socketId)) sockets.set(socketId, !!active);
  return { before, after: isOnline(id) };
}

function removeSocket(userId, socketId) {
  const id = userId.toString();
  const before = isOnline(id);
  const sockets = users.get(id);
  if (sockets) {
    sockets.delete(socketId);
    if (sockets.size === 0) users.delete(id);
  }
  return { before, after: isOnline(id), stillConnected: users.has(id) };
}

// For the admin dashboard
function listOnline() {
  return [...users.entries()].filter(([, s]) => anyActive(s)).map(([id]) => id);
}
const connectedCount = () => users.size;

module.exports = { addSocket, setActive, removeSocket, isOnline, isConnected, listOnline, connectedCount };
