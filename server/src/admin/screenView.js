// Screen view: an owner asks to see another admin's screen live.
//
// Flow (all over the /admin socket):
//   1. Owner  -> sv:request {adminId}      server checks and forwards it to that admin
//   2. Admin  -> sv:answer  {id, accept}   the admin's browser asks them which screen to share
//   3. Both   -> sv:signal  {id, data}     WebRTC offer/answer/ICE, passed only between these two
//   4. Either -> sv:end     {id}           stops it (closing the tab also stops it)
//
// The admin always has to click "Share" and pick a screen: browsers never allow a
// silent capture. While it runs they see a red "being viewed" bar with a Stop button.
// Every request, answer and end is written to the audit log. The video goes
// browser-to-browser and is never stored on the server.

const crypto = require('crypto');
const Admin = require('../models/Admin');
const AuditLog = require('../models/AuditLog');

const ASK_TIMEOUT_MS = 60 * 1000; // a request nobody answers is cancelled after 1 minute
const adminRoom = (id) => `admin:${id}`; // same room name as meetings.js: every tab of that admin

// id -> { viewer: {sid, adminId, name}, sharer: {sid, adminId, name, email}, live, timer }
const sessions = new Map();

function audit(socket, action, sharer, details = {}) {
  return AuditLog.create({
    admin: socket.admin._id, adminEmail: socket.admin.email, action,
    targetType: 'admin', targetId: String(sharer.adminId),
    details: { name: sharer.name, email: sharer.email, ...details },
    ip: socket.handshake.headers['x-forwarded-for']?.split(',')[0]?.trim() || socket.handshake.address,
  }).catch((err) => console.error('audit log failed:', err.message));
}

function setupSocket(io) {
  const nsp = io.of('/admin');

  // Stop a session and tell both sides (and the sharer's other tabs)
  const end = (id, why) => {
    const s = sessions.get(id);
    if (!s) return;
    clearTimeout(s.timer);
    sessions.delete(id);
    nsp.to(s.viewer.sid).emit('sv:ended', { id, why });
    nsp.to(adminRoom(s.sharer.adminId)).emit('sv:ended', { id, why });
  };

  nsp.on('connection', (socket) => {
    const me = () => String(socket.admin._id);

    // 1. Owner asks to see an admin's screen
    socket.on('sv:request', async ({ adminId } = {}, ack = () => {}) => {
      try {
        if (socket.admin.role !== 'owner') return ack({ error: 'Only owners can view screens.' });
        if (String(adminId) === me()) return ack({ error: "That's you." });
        const target = await Admin.findById(adminId).select('name email active').lean().catch(() => null);
        if (!target || !target.active) return ack({ error: 'Admin not found.' });
        const tabs = await nsp.in(adminRoom(adminId)).fetchSockets();
        if (!tabs.length) return ack({ error: `${target.name} is not online in the admin panel right now.` });

        const id = crypto.randomUUID();
        const s = {
          viewer: { sid: socket.id, adminId: me(), name: socket.admin.name },
          sharer: { sid: null, adminId: String(adminId), name: target.name, email: target.email },
          live: false,
        };
        s.timer = setTimeout(() => {
          if (!sessions.get(id)?.live) { end(id, 'no-answer'); audit(socket, 'screen_view_no_answer', s.sharer); }
        }, ASK_TIMEOUT_MS);
        sessions.set(id, s);
        nsp.to(adminRoom(adminId)).emit('sv:request', { id, from: socket.admin.name });
        audit(socket, 'screen_view_requested', s.sharer);
        ack({ id, name: target.name });
      } catch {
        ack({ error: 'Could not send the request.' });
      }
    });

    // 2. The admin answers (from whichever tab they clicked in)
    socket.on('sv:answer', ({ id, accept } = {}) => {
      const s = sessions.get(id);
      if (!s || s.live || s.sharer.adminId !== me()) return;
      if (!accept) {
        audit(socket, 'screen_view_declined', s.sharer);
        return end(id, 'declined');
      }
      clearTimeout(s.timer);
      s.live = true;
      s.sharer.sid = socket.id;
      socket.to(adminRoom(me())).emit('sv:ended', { id, why: 'answered-elsewhere' }); // close the pop-up in their other tabs
      nsp.to(s.viewer.sid).emit('sv:accepted', { id });
      audit(socket, 'screen_view_started', s.sharer, { viewer: s.viewer.name });
    });

    // 3. WebRTC signalling, only between the two people in this session
    socket.on('sv:signal', ({ id, data } = {}) => {
      const s = sessions.get(id);
      if (!s?.live) return;
      const to = socket.id === s.viewer.sid ? s.sharer.sid : socket.id === s.sharer.sid ? s.viewer.sid : null;
      if (to) nsp.to(to).emit('sv:signal', { id, data });
    });

    // 4. Either side stops
    socket.on('sv:end', ({ id } = {}) => {
      const s = sessions.get(id);
      if (!s || (socket.id !== s.viewer.sid && socket.id !== s.sharer.sid && s.sharer.adminId !== me())) return;
      if (s.live) audit(socket, 'screen_view_ended', s.sharer, { by: socket.admin.name });
      end(id, socket.id === s.viewer.sid ? 'viewer-stopped' : 'sharer-stopped');
    });

    // Closing the tab ends any session this tab was part of
    socket.on('disconnect', () => {
      for (const [id, s] of sessions) {
        if (s.viewer.sid !== socket.id && s.sharer.sid !== socket.id) continue;
        if (s.live) audit(socket, 'screen_view_ended', s.sharer, { by: socket.admin.name, why: 'tab closed' });
        end(id, 'disconnected');
      }
    });
  });
}

module.exports = { setupSocket, _sessions: sessions };
