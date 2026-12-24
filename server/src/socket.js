const Message = require('./models/Message');
const User = require('./models/User');
const { verifyToken, checkUser } = require('./middleware/auth');
const { scanMessage } = require('./admin/moderation');
const activity = require('./admin/activity');
const { blockedBetween } = require('./blocking');
const Group = require('./models/Group');
const VoiceNote = require('./models/VoiceNote');
const Photo = require('./models/Photo');
const { groupRoom, emitTo, resolveTarget, canSee, forUser, patchOf, replySnapshot, sameChat, sid, isViewOnce } = require('./chat');
const { maybeAutoReply, focusBlocksCall } = require('./focus');
const bots = require('./bots/engine');
const { mentionsIn } = require('./mentions');
const { endLocation, patchFor } = require('./liveLocation');
const mongoose = require('mongoose');
const meet = require('./meet');

const EDIT_WINDOW_MS = 15 * 60 * 1000; // edit within 15 minutes
const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000; // delete for everyone within 2 days
const getMsg = async (id) => (mongoose.isValidObjectId(id) ? Message.findById(id) : null);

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
  meet.init(io);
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
    meet.attach(socket, me); // Zoom-style meetings (meet.js)
    // Join a room for every group I'm in
    try {
      const groups = await Group.find({ members: me }).select('_id').lean();
      groups.forEach((g) => socket.join(groupRoom(g._id)));
    } catch {}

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

    // Listen together (shared YouTube player per chat): music.js
    require('./music').attach(io, socket, me);

    // ---------- Chat ----------
    socket.on('message:send', async ({ to, group, text, type = 'text', gif, sticker, replyTo, forwardOf }, ack = () => {}) => {
      try {
        if (!to && !group) return ack({ error: 'No recipient' });
        const self = await User.findById(me).select('banned mutedUntil').lean();
        if (!self || self.banned) return ack({ error: 'Your account has been banned.' });
        if (self.mutedUntil && self.mutedUntil > new Date()) {
          const mins = Math.ceil((self.mutedUntil - Date.now()) / 60000);
          return ack({ error: `You can't send messages for ${mins} more minute${mins === 1 ? '' : 's'}.`, muted: true, until: self.mutedUntil });
        }
        const target = await resolveTarget(me, { to, group });
        if (target.error) return ack({ error: target.error, blocked: !!target.blocked });

        const data = { from: me, type: 'text' };
        if (target.group) data.group = target.group;
        else data.to = target.to;

        if (forwardOf) {
          // Forward: copy the content of a message I can see
          const orig = await getMsg(forwardOf);
          if (!orig || orig.deleted || orig.removedByAdmin || isViewOnce(orig) || ['call', 'system', 'poll', 'todo', 'expense', 'location', 'meet'].includes(orig.type) || !(await canSee(me, orig)))
            return ack({ error: 'This message can’t be forwarded' });
          Object.assign(data, { type: orig.type, text: orig.text, imageUrl: orig.imageUrl, audioUrl: orig.audioUrl, sticker: orig.sticker, media: orig.media, file: orig.type === 'file' ? orig.file : undefined, forwarded: true });
        } else if (type === 'gif') {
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

        if (replyTo && !forwardOf) {
          const orig = await getMsg(replyTo);
          if (orig && sameChat(orig, data)) data.replyTo = replySnapshot(orig);
        }

        if (target.group && data.type === 'text' && data.text && !forwardOf) data.mentions = await mentionsIn(data.text, target.groupDoc, me);
        data.status = target.group ? 'delivered' : isConnected(target.to) ? 'delivered' : 'sent';
        const message = await Message.create(data);
        const out = forUser(message, me);
        if (target.group) socket.to(groupRoom(target.group)).emit('message:new', out);
        else {
          io.to(target.to).emit('message:new', out);
          socket.to(me).emit('message:new', out); // my other open tabs
        }
        ack({ message: out });
        scanMessage(io, message); // safety checks (never blocks sending)
        if (!target.group) maybeAutoReply(io, message); // Focus mode
        bots.onMessage(io, message); // Chat Net bots answer (private chats and groups)
      } catch (err) {
        console.error(err);
        ack({ error: 'Could not send' });
      }
    });

    // React with an emoji (tap the same one again to remove it)
    socket.on('message:react', async ({ id, emoji }, ack = () => {}) => {
      try {
        const m = await getMsg(id);
        if (!m || m.deleted || ['system'].includes(m.type) || !(await canSee(me, m))) return ack({ error: 'Not found' });
        emoji = typeof emoji === 'string' ? emoji.trim() : '';
        if (emoji && ([...emoji].length > 4 || /[\w<>]/.test(emoji))) return ack({ error: 'Invalid reaction' });
        const mine = (m.reactions || []).find((r) => String(r.user) === me);
        const others = (m.reactions || []).filter((r) => String(r.user) !== me);
        m.reactions = emoji && mine?.emoji !== emoji ? [...others, { user: me, emoji }] : others;
        await m.save();
        emitTo(io, m, 'message:patch', patchOf(m));
        ack({ ok: true, reactions: m.reactions });
      } catch (err) { console.error(err); ack({ error: 'Could not react' }); }
    });

    // Edit my own text message (within 15 minutes)
    socket.on('message:edit', async ({ id, text }, ack = () => {}) => {
      try {
        const m = await getMsg(id);
        if (!m || String(m.from) !== me || m.deleted || m.removedByAdmin) return ack({ error: 'You can only edit your own messages.' });
        if (m.type !== 'text' || m.forwarded) return ack({ error: 'Only text messages can be edited.' });
        if (Date.now() - new Date(m.createdAt) > EDIT_WINDOW_MS) return ack({ error: 'Messages can only be edited for 15 minutes.' });
        text = (text || '').toString().trim().slice(0, 4000);
        if (!text) return ack({ error: 'Message can’t be empty' });
        if (text === m.text) return ack({ ok: true });
        m.text = text;
        m.editedAt = new Date();
        if (m.group) { const g = await Group.findById(m.group).select('members admins').lean(); if (g) m.mentions = await mentionsIn(text, g, me); }
        await m.save();
        emitTo(io, m, 'message:patch', patchOf(m));
        ack({ ok: true });
        scanMessage(io, m);
      } catch (err) { console.error(err); ack({ error: 'Could not edit' }); }
    });

    // Delete for me, or for everyone (my own message, within 2 days)
    socket.on('message:delete', async ({ id, forEveryone }, ack = () => {}) => {
      try {
        const m = await getMsg(id);
        if (!m || !(await canSee(me, m))) return ack({ error: 'Not found' });
        if (!forEveryone) {
          await Message.updateOne({ _id: m._id }, { $addToSet: { hiddenFor: me } });
          io.to(me).emit('message:patch', { _id: sid(m._id), hidden: true });
          return ack({ ok: true });
        }
        if (String(m.from) !== me) return ack({ error: 'You can only delete your own messages for everyone.' });
        if (m.type === 'call' || m.type === 'system') return ack({ error: 'This can’t be deleted for everyone.' });
        if (Date.now() - new Date(m.createdAt) > DELETE_WINDOW_MS) return ack({ error: 'Messages older than 2 days can only be deleted for you.' });
        const voiceKey = m.audioUrl && !m.forwarded ? m.audioUrl.split('/').pop() : null;
        const photoUrl = m.type === 'image' && m.imageUrl?.startsWith('/api/media/photo/') ? m.imageUrl : null;
        if (isViewOnce(m) && m.viewOnce.key) { Photo.deleteOne({ key: m.viewOnce.key }).catch(() => {}); m.viewOnce.key = undefined; m.viewOnce.expired = true; }
        if (m.type === 'location') { m.location.ended = true; m.location.lat = undefined; m.location.lng = undefined; }
        m.deleted = true;
        m.text = ''; m.imageUrl = undefined; m.audioUrl = undefined; m.sticker = undefined; m.reactions = []; m.replyTo = undefined;
        await m.save();
        if (photoUrl && !(await Message.exists({ imageUrl: photoUrl }))) Photo.deleteOne({ key: photoUrl.split('/').pop() }).catch(() => {});
        if (voiceKey && !(await Message.exists({ audioUrl: `/api/media/voice/${voiceKey}` }))) VoiceNote.deleteOne({ key: voiceKey }).catch(() => {});
        emitTo(io, m, 'message:patch', patchOf(m));
        ack({ ok: true });
      } catch (err) { console.error(err); ack({ error: 'Could not delete' }); }
    });

    // Star / unstar (only I see my stars)
    socket.on('message:star', async ({ id, on }, ack = () => {}) => {
      try {
        const m = await getMsg(id);
        if (!m || m.deleted || !(await canSee(me, m))) return ack({ error: 'Not found' });
        await Message.updateOne({ _id: m._id }, on ? { $addToSet: { starredBy: me } } : { $pull: { starredBy: me } });
        io.to(me).emit('message:patch', { _id: sid(m._id), starred: !!on });
        ack({ ok: true });
      } catch (err) { console.error(err); ack({ error: 'Could not star' }); }
    });

    // Live location: my phone sends new positions while I share
    socket.on('location:update', async ({ id, lat, lng, accuracy } = {}, ack = () => {}) => {
      try {
        const m = await getMsg(id);
        if (!m || m.type !== 'location' || String(m.from) !== me || m.deleted) return ack({ error: 'Not found' });
        if (m.location.ended) return ack({ ended: true });
        if (m.location.expiresAt <= new Date()) { await endLocation(io, m); return ack({ ended: true }); }
        lat = Number(lat); lng = Number(lng);
        if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return ack({ error: 'Bad position' });
        if (m.location.updatedAt && Date.now() - new Date(m.location.updatedAt) < 1000) return ack({ ok: true }); // at most once a second
        m.location.lat = lat; m.location.lng = lng; m.location.accuracy = Math.min(Number(accuracy) || 0, 100000); m.location.updatedAt = new Date();
        await m.save();
        emitTo(io, m, 'message:patch', patchFor(m));
        ack({ ok: true });
      } catch (err) { console.error(err); ack({ error: 'Could not update' }); }
    });
    socket.on('location:stop', async ({ id } = {}, ack = () => {}) => {
      try {
        const m = await getMsg(id);
        if (!m || m.type !== 'location' || String(m.from) !== me) return ack({ error: 'Not found' });
        await endLocation(io, m);
        ack({ ok: true });
      } catch (err) { console.error(err); ack({ error: 'Could not stop' }); }
    });

    socket.on('messages:read', async ({ from, group }) => {
      if (group) {
        if (!mongoose.isValidObjectId(group)) return;
        const g = await Group.findById(group);
        if (!g || !g.members.map(String).includes(me)) return;
        g.reads = [...(g.reads || []).filter((r) => String(r.user) !== me), { user: me, at: new Date() }];
        await g.save();
        socket.to(me).emit('conversation:read', { userId: String(group) });
        return;
      }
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

    socket.on('typing', ({ to, group, isTyping }) => {
      if (group) {
        if (socket.rooms.has(groupRoom(group))) socket.to(groupRoom(group)).emit('typing', { from: me, group: String(group), isTyping: !!isTyping });
      } else if (to) io.to(to).emit('typing', { from: me, isTyping: !!isTyping });
    });

    // ---------- Calls (WebRTC signaling) ----------
    socket.on('call:invite', async ({ callId, to, kind, offer }, ack = () => {}) => {
      kind = kind === 'video' ? 'video' : 'voice';
      if (!callId || !to || !offer || to === me) return ack({ ok: false, reason: 'invalid' });

      const caller = await User.findById(me);
      if (!caller || !(await User.exists({ _id: to }))) return ack({ ok: false, reason: 'invalid' });
      if (await User.exists({ _id: to, isBot: true })) return ack({ ok: false, reason: 'bot' }); // bots can't take calls
      if (await blockedBetween(me, to)) return ack({ ok: false, reason: 'blocked' });

      const call = { id: callId, from: me, to, kind, startedAt: null, timer: null };

      // The other person is in Focus mode and you're not on their list: it shows as a missed call for them
      const focusUntil = await focusBlocksCall(to, me);
      if (focusUntil) {
        calls.set(callId, call);
        finishCall(call, 'missed');
        return ack({ ok: false, reason: 'focus', until: focusUntil });
      }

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
