const Message = require('./models/Message');
const User = require('./models/User');
const { verifyToken } = require('./middleware/auth');
const { addSocket, removeSocket, isOnline } = require('./presence');

const RING_TIMEOUT_MS = 45 * 1000;

// Active calls: callId -> { id, from, to, kind, startedAt, timer }
const calls = new Map();
// userId -> callId (so we know who is busy)
const userCall = new Map();

module.exports = function setupSocket(io) {
  io.use((socket, next) => {
    try {
      socket.userId = verifyToken(socket.handshake.auth?.token).id;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  async function finishCall(call, outcome) {
    if (!calls.has(call.id)) return;
    clearTimeout(call.timer);
    calls.delete(call.id);
    if (userCall.get(call.from) === call.id) userCall.delete(call.from);
    if (userCall.get(call.to) === call.id) userCall.delete(call.to);

    const duration = call.startedAt ? Math.round((Date.now() - call.startedAt) / 1000) : 0;
    try {
      const message = await Message.create({
        from: call.from,
        to: call.to,
        type: 'call',
        call: { kind: call.kind, status: call.startedAt ? 'completed' : outcome, duration },
        status: isOnline(call.to) ? 'delivered' : 'sent',
      });
      io.to(call.from).to(call.to).emit('message:new', message);
    } catch (err) {
      console.error('Could not save call log', err);
    }
  }

  io.on('connection', async (socket) => {
    const me = socket.userId;
    socket.join(me);

    const cameOnline = addSocket(me, socket.id);
    if (cameOnline) {
      socket.broadcast.emit('presence', { userId: me, online: true });

      // Everything waiting for me is now delivered (2 grey ticks for the sender)
      const pending = await Message.find({ to: me, status: 'sent' }).distinct('from');
      if (pending.length) {
        await Message.updateMany({ to: me, status: 'sent' }, { status: 'delivered' });
        pending.forEach((senderId) =>
          io.to(senderId.toString()).emit('messages:delivered', { to: me })
        );
      }
    }

    // ---------- Chat ----------
    socket.on('message:send', async ({ to, text }, ack = () => {}) => {
      try {
        text = (text || '').toString().trim().slice(0, 4000);
        if (!text || !to) return ack({ error: 'Empty message' });
        if (!(await User.exists({ _id: to }))) return ack({ error: 'Unknown user' });

        const message = await Message.create({
          from: me,
          to,
          type: 'text',
          text,
          status: isOnline(to) ? 'delivered' : 'sent',
        });
        io.to(to).emit('message:new', message);
        socket.to(me).emit('message:new', message); // my other open tabs
        ack({ message });
      } catch (err) {
        console.error(err);
        ack({ error: 'Could not send' });
      }
    });

    socket.on('messages:read', async ({ from }) => {
      if (!from) return;
      const res = await Message.updateMany(
        { from, to: me, status: { $ne: 'read' } },
        { status: 'read' }
      );
      if (res.modifiedCount > 0) io.to(from).emit('messages:read', { by: me });
      socket.to(me).emit('conversation:read', { userId: from });
    });

    socket.on('typing', ({ to, isTyping }) => {
      if (to) io.to(to).emit('typing', { from: me, isTyping: !!isTyping });
    });

    // ---------- Calls (WebRTC signaling) ----------
    socket.on('call:invite', async ({ callId, to, kind, offer }, ack = () => {}) => {
      kind = kind === 'video' ? 'video' : 'voice';
      if (!callId || !to || !offer || to === me) return ack({ ok: false, reason: 'invalid' });

      const caller = await User.findById(me);
      if (!caller || !(await User.exists({ _id: to }))) return ack({ ok: false, reason: 'invalid' });

      const call = { id: callId, from: me, to, kind, startedAt: null, timer: null };

      if (userCall.has(me)) return ack({ ok: false, reason: 'busy-self' });
      if (userCall.has(to)) {
        calls.set(callId, call);
        finishCall(call, 'missed');
        return ack({ ok: false, reason: 'busy' });
      }

      calls.set(callId, call);
      userCall.set(me, callId);
      userCall.set(to, callId);

      call.timer = setTimeout(() => {
        if (calls.has(callId) && !call.startedAt) {
          io.to(me).to(to).emit('call:ended', { callId, reason: 'no-answer' });
          finishCall(call, 'missed');
        }
      }, RING_TIMEOUT_MS);

      io.to(to).emit('call:incoming', { callId, from: caller.toPublic(), kind, offer });
      ack({ ok: true, ringing: isOnline(to) });
    });

    socket.on('call:answer', ({ callId, answer }) => {
      const call = calls.get(callId);
      if (!call || call.to !== me) return;
      call.startedAt = Date.now();
      clearTimeout(call.timer);
      io.to(call.from).emit('call:answered', { callId, answer });
      socket.to(me).emit('call:ended', { callId, reason: 'answered-elsewhere' });
    });

    socket.on('call:reject', ({ callId }) => {
      const call = calls.get(callId);
      if (!call || call.to !== me) return;
      io.to(call.from).emit('call:ended', { callId, reason: 'declined' });
      socket.to(me).emit('call:ended', { callId, reason: 'declined-elsewhere' });
      finishCall(call, 'declined');
    });

    socket.on('call:end', ({ callId }) => {
      const call = calls.get(callId);
      if (!call || (call.from !== me && call.to !== me)) return;
      const other = call.from === me ? call.to : call.from;
      io.to(other).emit('call:ended', { callId, reason: 'hangup' });
      socket.to(me).emit('call:ended', { callId, reason: 'hangup' });
      finishCall(call, 'missed');
    });

    // ---------- Disconnect ----------
    socket.on('disconnect', async () => {
      const wentOffline = removeSocket(me, socket.id);
      if (!wentOffline) return;

      const lastSeen = new Date();
      await User.updateOne({ _id: me }, { lastSeen }).catch(() => {});
      io.emit('presence', { userId: me, online: false, lastSeen });

      const callId = userCall.get(me);
      const call = callId && calls.get(callId);
      if (call) {
        const other = call.from === me ? call.to : call.from;
        io.to(other).emit('call:ended', { callId, reason: 'disconnected' });
        finishCall(call, 'missed');
      }
    });
  });
};
