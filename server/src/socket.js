const Message = require('./models/Message');
const User = require('./models/User');
const { verifyToken, checkUser } = require('./middleware/auth');
const { scanMessage } = require('./admin/moderation');
const activity = require('./admin/activity');
const { blockedBetween } = require('./blocking');

// Has this user chosen to hide their online / last seen?
const presenceHidden = async (id) => !!(await User.findById(id).select('privacy').lean())?.privacy?.hideLastSeen;
const { addSocket, setActive, removeSocket, isConnected } = require('./presence');

const STICKER_ID = /^[a-z0-9-]{1,30}$/;
// Only allow GIF links from GIPHY's media servers
const GIF_URL = /^https:\/\/media\d*\.giphy\.com\/[^\s"'<>]+$/;

const RING_TIMEOUT_MS = 45 * 1000;

// Active calls: callId -> { id, from, to, kind, startedAt, timer }
const calls = new Map();
// userId -> callId (so we know who is busy)
const userCall = new Map();

module.exports = function setupSocket(io) {
  io.use(async (socket, next) => {
    try {
      const payload = verifyToken(socket.handshake.auth?.token);
      const r = await checkUser(payload);
      if (!r.ok) return next(new Error(r.banned ? 'banned' : 'unauthorized'));
      socket.userId = payload.id;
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
        status: isConnected(call.to) ? 'delivered' : 'sent',
      });
      io.to(call.from).to(call.to).emit('message:new', message);
    } catch (err) {
      console.error('Could not save call log', err);
    }
  }

  io.on('connection', async (socket) => {
    const me = socket.userId;
    socket.join(me);

    const wasConnected = isConnected(me);
    const visible = socket.handshake.auth?.active !== false;
    const p = addSocket(me, socket.id, visible);
    if (!p.before && p.after) {
      if (!(await presenceHidden(me))) socket.broadcast.emit('presence', { userId: me, online: true });
      activity.wentOnline(me);
    }

    // Tell everyone when I go "away" (app hidden) or come back
    const announce = async ({ before, after }) => {
      if (before === after) return;
      const hidden = await presenceHidden(me);
      if (after) {
        activity.wentOnline(me);
        if (!hidden) io.emit('presence', { userId: me, online: true });
        return;
      }
      activity.wentOffline(me);
      const lastSeen = new Date();
      await User.updateOne({ _id: me }, { lastSeen }).catch(() => {});
      if (!hidden) io.emit('presence', { userId: me, online: false, lastSeen });
    };

    socket.on('presence:state', ({ active } = {}) => announce(setActive(me, socket.id, !!active)));

    if (!wasConnected) {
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
    socket.on('message:send', async ({ to, text, type = 'text', gif, sticker }, ack = () => {}) => {
      try {
        if (!to) return ack({ error: 'No recipient' });
        const self = await User.findById(me).select('banned mutedUntil').lean();
        if (!self || self.banned) return ack({ error: 'Your account has been banned.' });
        if (self.mutedUntil && self.mutedUntil > new Date()) {
          const mins = Math.ceil((self.mutedUntil - Date.now()) / 60000);
          return ack({ error: `You can't send messages for ${mins} more minute${mins === 1 ? '' : 's'}.`, muted: true, until: self.mutedUntil });
        }
        const data = { from: me, to, type: 'text' };

        if (type === 'gif') {
          if (!gif || !GIF_URL.test(gif.url || '')) return ack({ error: 'Invalid GIF' });
          data.type = 'gif';
          data.imageUrl = gif.url;
          data.media = { width: Number(gif.width) || 0, height: Number(gif.height) || 0 };
        } else if (type === 'sticker') {
          if (!STICKER_ID.test(sticker || '')) return ack({ error: 'Invalid sticker' });
          data.type = 'sticker';
          data.sticker = sticker;
        } else {
          text = (text || '').toString().trim().slice(0, 4000);
          if (!text) return ack({ error: 'Empty message' });
          data.text = text;
        }
        if (!(await User.exists({ _id: to }))) return ack({ error: 'Unknown user' });
        const blockErr = await blockedBetween(me, to);
        if (blockErr) return ack({ error: blockErr, blocked: true });

        data.status = isConnected(to) ? 'delivered' : 'sent';
        const message = await Message.create(data);
        io.to(to).emit('message:new', message);
        socket.to(me).emit('message:new', message); // my other open tabs
        ack({ message });
        scanMessage(io, message); // safety checks (never blocks sending)
      } catch (err) {
        console.error(err);
        ack({ error: 'Could not send' });
      }
    });

    socket.on('messages:read', async ({ from }) => {
      if (!from) return;
      // Turned off blue ticks? Mark read for me, but the sender keeps seeing grey ticks.
      const reader = await User.findById(me).select('privacy').lean();
      const receipts = reader?.privacy?.readReceipts !== false;
      const res = await Message.updateMany(
        { from, to: me, status: { $ne: 'read' } },
        receipts ? { status: 'read' } : { status: 'read', readHidden: true }
      );
      if (receipts && res.modifiedCount > 0) io.to(from).emit('messages:read', { by: me });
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
      if (await blockedBetween(me, to)) return ack({ ok: false, reason: 'blocked' });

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
      ack({ ok: true, ringing: isConnected(to) });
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

    socket.on('call:end', ({ callId, reason }) => {
      const call = calls.get(callId);
      if (!call || (call.from !== me && call.to !== me)) return;
      const other = call.from === me ? call.to : call.from;
      // pass on why the call ended, so both people see the same message
      const why = ['failed', 'lost'].includes(reason) ? reason : 'hangup';
      io.to(other).emit('call:ended', { callId, reason: why });
      socket.to(me).emit('call:ended', { callId, reason: 'hangup' });
      finishCall(call, 'missed');
    });

    // ---------- Disconnect ----------
    socket.on('disconnect', async () => {
      const r = removeSocket(me, socket.id);
      await announce(r);
      if (r.stillConnected) return;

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
