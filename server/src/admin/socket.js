const { adminFromToken } = require('./auth');
const { listOnline, connectedCount } = require('../presence');

// Live channel for the admin site: new flags / reports / tickets pop up instantly.
module.exports = function setupAdminSocket(io) {
  const nsp = io.of('/admin');
  nsp.use(async (socket, next) => {
    try {
      socket.admin = await adminFromToken(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  nsp.on('connection', (socket) => {
    socket.join('admins');
    socket.emit('online', { online: listOnline().length, connected: connectedCount() });
  });
  setInterval(() => {
    if (nsp.sockets.size) nsp.to('admins').emit('online', { online: listOnline().length, connected: connectedCount() });
  }, 15000).unref();
};
