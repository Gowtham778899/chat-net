// Admin meetings: schedule meetings for the admin team, run a live video room (browser-to-browser),
// keep notes and action items. Every change is written to the audit log.
const express = require('express');
const mongoose = require('mongoose');
const Meeting = require('../models/Meeting');
const Admin = require('../models/Admin');
const AuditLog = require('../models/AuditLog');
const { requireAdmin, audit } = require('./auth');
const { emailReady, sendMail } = require('../mailer');
const iceRoutes = require('../routes/ice');

const MAX_IN_ROOM = 8;
const REMIND_BEFORE_MS = 10 * 60 * 1000;
const sid = (v) => (v ? String(v._id || v) : undefined);
const isId = (v) => mongoose.isValidObjectId(v);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let nsp = null; // the /admin socket namespace
const rooms = new Map(); // meetingId -> Map(socketId -> { adminId, name, role, cam, mic, joinedAt })

const adminRoom = (id) => `admin:${id}`;
const meetRoom = (id) => `mt:${id}`;
const toAdmins = (ids, event, data) => { if (nsp) [...new Set(ids.map(String))].forEach((id) => nsp.to(adminRoom(id)).emit(event, data)); };

const people = (m) => [sid(m.createdBy), ...(m.attendees || []).map(sid)].filter(Boolean);
const isIn = (m, admin) => people(m).includes(String(admin._id));
const canSee = (m, admin) => admin.role === 'owner' || isIn(m, admin);
const canManage = (m, admin) => admin.role === 'owner' || sid(m.createdBy) === String(admin._id);

const card = (a) => a && ({ _id: String(a._id), name: a.name, email: a.email, role: a.role });
const liveMembers = (id) => [...(rooms.get(String(id))?.values() || [])].map((p) => ({ adminId: p.adminId, name: p.name, cam: p.cam, mic: p.mic }));

function publicMeeting(m, admin) {
  const end = new Date(new Date(m.startsAt).getTime() + m.durationMin * 60000);
  const live = liveMembers(m._id);
  return {
    _id: String(m._id), title: m.title, agenda: m.agenda, startsAt: m.startsAt, endsAt: end, durationMin: m.durationMin,
    status: m.status, live: live.length > 0, liveMembers: live,
    createdBy: card(m.createdBy), attendees: (m.attendees || []).map(card).filter(Boolean),
    notes: m.notes, notesUpdatedAt: m.notesUpdatedAt, notesUpdatedBy: card(m.notesUpdatedBy),
    actions: (m.actions || []).map((a) => ({ _id: String(a._id), text: a.text, owner: card(a.owner), due: a.due, done: a.done, doneAt: a.doneAt, createdAt: a.createdAt })),
    startedAt: m.startedAt, endedAt: m.endedAt, createdAt: m.createdAt,
    canManage: admin ? canManage(m, admin) : false,
  };
}
const POP = [
  { path: 'createdBy', select: 'name email role' },
  { path: 'attendees', select: 'name email role' },
  { path: 'notesUpdatedBy', select: 'name email role' },
  { path: 'actions.owner', select: 'name email role' },
];
const load = (id) => (isId(id) ? Meeting.findById(id).populate(POP) : null);
const summary = (m) => ({ _id: String(m._id), title: m.title, startsAt: m.startsAt, durationMin: m.durationMin, status: m.status });

// ---------- email ----------
const fmtIST = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' IST';
const gcal = (m) => {
  const f = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(new Date(m.startsAt).getTime() + m.durationMin * 60000);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: m.title, dates: `${f(m.startsAt)}/${f(end)}`, details: m.agenda || 'Chat Net admin meeting' });
  return `https://calendar.google.com/calendar/render?${q}`;
};
function meetingEmail(kind, m, actor, link) {
  const heads = { invite: 'You’re invited to a meeting', update: 'A meeting was changed', cancel: 'A meeting was cancelled' };
  const head = heads[kind];
  const btn = kind === 'cancel' ? '' : `<tr><td style="padding-top:22px;"><a href="${esc(link)}" style="display:inline-block;background:#6253e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px;">Open meeting</a>
      &nbsp; <a href="${esc(gcal(m))}" style="color:#a99cff;font-size:13px;">Add to Google Calendar</a></td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#09090b;font-family:Inter,Segoe UI,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#09090b;padding:32px 12px;"><tr><td align="center">
    <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#18181b;border:1px solid #27272a;border-radius:24px;padding:30px;color:#fafafa;">
      <tr><td style="font-size:13px;font-weight:700;letter-spacing:1.5px;color:#a99cff;text-transform:uppercase;">Chat Net Admin · Meetings</td></tr>
      <tr><td style="padding-top:14px;font-size:20px;font-weight:700;">${esc(head)}</td></tr>
      <tr><td style="padding-top:16px;font-size:18px;font-weight:600;${kind === 'cancel' ? 'text-decoration:line-through;color:#a1a1aa;' : ''}">${esc(m.title)}</td></tr>
      <tr><td style="padding-top:6px;font-size:14px;color:#d4d4d8;">🗓️ ${esc(fmtIST(m.startsAt))} · ${m.durationMin} min</td></tr>
      ${m.agenda ? `<tr><td style="padding-top:14px;font-size:14px;color:#a1a1aa;white-space:pre-wrap;">${esc(m.agenda)}</td></tr>` : ''}
      <tr><td style="padding-top:14px;font-size:13px;color:#71717a;">${kind === 'cancel' ? 'Cancelled' : kind === 'update' ? 'Updated' : 'Scheduled'} by ${esc(actor.name)}</td></tr>
      ${btn}
    </table>
  </td></tr></table></body></html>`;
  const text = `${head}\n\n${m.title}\n${fmtIST(m.startsAt)} · ${m.durationMin} min\n${m.agenda ? `\n${m.agenda}\n` : ''}\nBy ${actor.name}${kind === 'cancel' ? '' : `\n\nOpen: ${link}`}`;
  const subject = `${kind === 'cancel' ? 'Cancelled: ' : kind === 'update' ? 'Updated: ' : 'Meeting: '}${m.title} — ${fmtIST(m.startsAt)}`;
  return { subject, html, text };
}
async function emailPeople(kind, m, actor, ids, req) {
  if (!emailReady()) return;
  const list = await Admin.find({ _id: { $in: ids.filter((id) => String(id) !== String(actor._id)) }, active: true }).select('email name');
  const link = `${req.protocol}://${req.get('host')}/admin#/meetings/${m._id}`;
  const mail = meetingEmail(kind, m, actor, link);
  await Promise.all(list.map((a) => sendMail({ to: a.email, ...mail }).catch((err) => console.error('meeting email failed:', a.email, err.message))));
}

// ---------- routes ----------
const router = express.Router();
router.use(requireAdmin);
router.use('/ice', iceRoutes);

const cleanIds = async (ids) => {
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(isId).map(String))];
  return (await Admin.find({ _id: { $in: list }, active: true }).select('_id')).map((a) => a._id);
};
function readBody(b, partial) {
  const out = {};
  if (!partial || b.title !== undefined) {
    const t = String(b.title || '').trim();
    if (!t) throw new Error('Give the meeting a title.');
    out.title = t.slice(0, 120);
  }
  if (!partial || b.startsAt !== undefined) {
    const d = new Date(b.startsAt);
    if (Number.isNaN(d.getTime())) throw new Error('Pick a valid date and time.');
    out.startsAt = d;
  }
  if (b.durationMin !== undefined) out.durationMin = Math.min(480, Math.max(5, Math.round(Number(b.durationMin) || 30)));
  if (b.agenda !== undefined) out.agenda = String(b.agenda || '').slice(0, 4000);
  return out;
}

// Admin team (for the attendee picker) — visible to every role, minimal fields only
router.get('/team', async (req, res) => {
  const team = await Admin.find({ active: true }).select('name email role').sort({ name: 1 });
  res.json({ team: team.map(card) });
});

// Upcoming meetings count for the sidebar badge (next 24 hours, or live now)
router.get('/summary', async (req, res) => {
  const me = req.admin._id;
  const soon = await Meeting.countDocuments({
    status: 'scheduled', $or: [{ createdBy: me }, { attendees: me }],
    startsAt: { $lte: new Date(Date.now() + 24 * 3600000), $gte: new Date(Date.now() - 8 * 3600000) },
  });
  res.json({ soon, live: [...rooms.keys()].length });
});

router.get('/', async (req, res) => {
  const scope = ['upcoming', 'past', 'cancelled', 'all'].includes(req.query.scope) ? req.query.scope : 'upcoming';
  const q = req.admin.role === 'owner' && req.query.mine !== '1' ? {} : { $or: [{ createdBy: req.admin._id }, { attendees: req.admin._id }] };
  const now = new Date();
  // "upcoming" keeps a meeting until its end time has passed (or it's live)
  if (scope === 'upcoming') Object.assign(q, { status: 'scheduled', startsAt: { $gte: new Date(now.getTime() - 8 * 3600000) } });
  if (scope === 'past') q.status = { $in: ['scheduled', 'ended'] };
  if (scope === 'cancelled') q.status = 'cancelled';
  let list = await Meeting.find(q).populate(POP).sort({ startsAt: scope === 'upcoming' ? 1 : -1 }).limit(200);
  const endOf = (m) => new Date(m.startsAt).getTime() + m.durationMin * 60000;
  if (scope === 'upcoming') list = list.filter((m) => endOf(m) > now.getTime() || rooms.has(String(m._id)));
  if (scope === 'past') list = list.filter((m) => m.status === 'ended' || (endOf(m) <= now.getTime() && !rooms.has(String(m._id))));
  res.json({ meetings: list.map((m) => publicMeeting(m, req.admin)) });
});

router.post('/', async (req, res) => {
  let data;
  try { data = readBody(req.body || {}, false); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (data.startsAt < new Date(Date.now() - 5 * 60000)) return res.status(400).json({ error: 'That time has already passed.' });
  const attendees = await cleanIds(req.body.attendees);
  const m = await Meeting.create({ ...data, attendees, createdBy: req.admin._id });
  await audit(req, 'meeting_created', 'meeting', m._id, { title: m.title, startsAt: m.startsAt, attendees: attendees.map(String) });
  const full = await load(m._id);
  toAdmins(attendees.filter((a) => String(a) !== String(req.admin._id)), 'meeting:invite', { ...summary(full), by: req.admin.name });
  emailPeople('invite', full, req.admin, attendees, req).catch(() => {});
  res.status(201).json({ meeting: publicMeeting(full, req.admin) });
});

router.get('/:id', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  res.json({ meeting: publicMeeting(m, req.admin) });
});

router.patch('/:id', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  if (!canManage(m, req.admin)) return res.status(403).json({ error: 'Only the organiser or an owner can change this meeting.' });
  if (m.status !== 'scheduled') return res.status(400).json({ error: `This meeting is ${m.status}.` });
  let data;
  try { data = readBody(req.body || {}, true); } catch (e) { return res.status(400).json({ error: e.message }); }
  const before = people(m);
  const timeChanged = data.startsAt && +data.startsAt !== +m.startsAt;
  Object.assign(m, data);
  if (timeChanged) m.reminderSent = false;
  if (req.body.attendees !== undefined) m.attendees = await cleanIds(req.body.attendees);
  await m.save();
  const full = await load(m._id);
  const after = people(full);
  const added = after.filter((id) => !before.includes(id));
  const kept = after.filter((id) => before.includes(id) && id !== String(req.admin._id));
  const removed = before.filter((id) => !after.includes(id));
  await audit(req, 'meeting_updated', 'meeting', m._id, { title: full.title, changes: Object.keys(data), added, removed });
  toAdmins(added, 'meeting:invite', { ...summary(full), by: req.admin.name });
  toAdmins(kept, 'meeting:updated', { ...summary(full), by: req.admin.name });
  toAdmins(removed, 'meeting:cancelled', { ...summary(full), by: req.admin.name, removed: true });
  emailPeople('invite', full, req.admin, added, req).catch(() => {});
  if (timeChanged || data.title) emailPeople('update', full, req.admin, kept, req).catch(() => {});
  res.json({ meeting: publicMeeting(full, req.admin) });
});

router.post('/:id/cancel', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  if (!canManage(m, req.admin)) return res.status(403).json({ error: 'Only the organiser or an owner can cancel this meeting.' });
  if (m.status !== 'scheduled') return res.status(400).json({ error: `This meeting is already ${m.status}.` });
  m.status = 'cancelled';
  await m.save();
  closeRoom(m._id, 'cancelled');
  await audit(req, 'meeting_cancelled', 'meeting', m._id, { title: m.title });
  const others = people(m).filter((id) => id !== String(req.admin._id));
  toAdmins(others, 'meeting:cancelled', { ...summary(m), by: req.admin.name });
  emailPeople('cancel', m, req.admin, others, req).catch(() => {});
  res.json({ meeting: publicMeeting(m, req.admin) });
});

router.post('/:id/end', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  if (!canManage(m, req.admin)) return res.status(403).json({ error: 'Only the organiser or an owner can end this meeting.' });
  if (m.status !== 'scheduled') return res.status(400).json({ error: `This meeting is already ${m.status}.` });
  m.status = 'ended';
  m.endedAt = new Date();
  await m.save();
  closeRoom(m._id, 'ended');
  await audit(req, 'meeting_ended', 'meeting', m._id, { title: m.title });
  res.json({ meeting: publicMeeting(m, req.admin) });
});

// Notes (any attendee can edit; last save wins and shows who saved)
router.put('/:id/notes', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  if (m.status === 'cancelled') return res.status(400).json({ error: 'This meeting was cancelled.' });
  m.notes = String(req.body?.notes || '').slice(0, 20000);
  m.notesUpdatedBy = req.admin._id;
  m.notesUpdatedAt = new Date();
  await m.save();
  await audit(req, 'meeting_notes', 'meeting', m._id, { title: m.title, length: m.notes.length });
  const full = await load(m._id);
  nsp?.to(meetRoom(m._id)).emit('mt:notes', { id: String(m._id), notes: full.notes, by: card(full.notesUpdatedBy), at: full.notesUpdatedAt });
  res.json({ meeting: publicMeeting(full, req.admin) });
});

// Action items
const ownerOk = (m, owner) => !owner || people(m).includes(String(owner));
router.post('/:id/actions', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  const text = String(req.body?.text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Write what needs to be done.' });
  const owner = isId(req.body?.owner) ? req.body.owner : undefined;
  if (!ownerOk(m, owner)) return res.status(400).json({ error: 'The owner must be in this meeting.' });
  const due = req.body?.due ? new Date(req.body.due) : undefined;
  m.actions.push({ text, owner, due: due && !Number.isNaN(due.getTime()) ? due : undefined, createdBy: req.admin._id });
  await m.save();
  await audit(req, 'meeting_action_added', 'meeting', m._id, { title: m.title, text, owner });
  if (owner && String(owner) !== String(req.admin._id)) toAdmins([owner], 'meeting:action', { meeting: summary(m), text, by: req.admin.name });
  res.status(201).json({ meeting: publicMeeting(await load(m._id), req.admin) });
});

router.patch('/:id/actions/:aid', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  const a = m.actions.id(req.params.aid);
  if (!a) return res.status(404).json({ error: 'Action item not found.' });
  const b = req.body || {};
  if (b.text !== undefined) { const t = String(b.text).trim().slice(0, 300); if (!t) return res.status(400).json({ error: 'Write what needs to be done.' }); a.text = t; }
  if (b.owner !== undefined) { const o = isId(b.owner) ? b.owner : undefined; if (!ownerOk(m, o)) return res.status(400).json({ error: 'The owner must be in this meeting.' }); a.owner = o; }
  if (b.due !== undefined) { const d = b.due ? new Date(b.due) : null; a.due = d && !Number.isNaN(d.getTime()) ? d : undefined; }
  if (b.done !== undefined) { a.done = !!b.done; a.doneAt = a.done ? new Date() : undefined; }
  await m.save();
  await audit(req, 'meeting_action_updated', 'meeting', m._id, { title: m.title, action: a.text, changes: Object.keys(b) });
  res.json({ meeting: publicMeeting(await load(m._id), req.admin) });
});

router.delete('/:id/actions/:aid', async (req, res) => {
  const m = await load(req.params.id);
  if (!m || !canSee(m, req.admin)) return res.status(404).json({ error: 'Meeting not found.' });
  const a = m.actions.id(req.params.aid);
  if (!a) return res.status(404).json({ error: 'Action item not found.' });
  const text = a.text;
  a.deleteOne();
  await m.save();
  await audit(req, 'meeting_action_deleted', 'meeting', m._id, { title: m.title, action: text });
  res.json({ meeting: publicMeeting(await load(m._id), req.admin) });
});

// ---------- live room (socket) ----------
const socketAudit = (socket, action, m, details) =>
  AuditLog.create({ admin: socket.admin._id, adminEmail: socket.admin.email, action, targetType: 'meeting', targetId: String(m._id), details: { title: m.title, ...details }, ip: socket.handshake.headers['x-forwarded-for']?.split(',')[0]?.trim() || socket.handshake.address })
    .catch((err) => console.error('audit log failed:', err.message));

const roomState = (id) => nsp?.to(meetRoom(id)).emit('mt:state', { id: String(id), members: [...(rooms.get(String(id))?.entries() || [])].map(([s, p]) => ({ sid: s, adminId: p.adminId, name: p.name, cam: p.cam, mic: p.mic })) });

function leaveRoom(socket, id, why = 'left') {
  const room = rooms.get(String(id));
  if (!room || !room.has(socket.id)) return;
  room.delete(socket.id);
  socket.leave(meetRoom(id));
  nsp?.to(meetRoom(id)).emit('mt:left', { id: String(id), sid: socket.id });
  if (!room.size) {
    rooms.delete(String(id));
    Meeting.findById(id).then((m) => m && toAdmins(people(m), 'meeting:idle', summary(m))).catch(() => {});
  } else roomState(id);
  Meeting.findById(id).then((m) => m && socketAudit(socket, 'meeting_left', m, { why })).catch(() => {});
}

function closeRoom(id, reason) {
  const room = rooms.get(String(id));
  nsp?.to(meetRoom(id)).emit('mt:ended', { id: String(id), reason });
  if (room) for (const s of room.keys()) nsp?.sockets.get(s)?.leave(meetRoom(id));
  rooms.delete(String(id));
}

function setupSocket(io) {
  nsp = io.of('/admin');
  nsp.on('connection', (socket) => {
    socket.join(adminRoom(socket.admin._id));
    const joined = new Set();

    socket.on('mt:join', async ({ id } = {}, ack = () => {}) => {
      try {
        const m = isId(id) ? await Meeting.findById(id) : null;
        if (!m || !canSee(m, socket.admin)) return ack({ error: 'Meeting not found.' });
        if (m.status !== 'scheduled') return ack({ error: `This meeting is ${m.status}.` });
        const room = rooms.get(String(id)) || new Map();
        if (!room.has(socket.id) && room.size >= MAX_IN_ROOM) return ack({ error: `The room is full (${MAX_IN_ROOM} people).` });
        const peers = [...room.keys()].filter((s) => s !== socket.id);
        const first = room.size === 0;
        room.set(socket.id, { adminId: String(socket.admin._id), name: socket.admin.name, role: socket.admin.role, cam: false, mic: false, joinedAt: Date.now() });
        rooms.set(String(id), room);
        socket.join(meetRoom(id));
        joined.add(String(id));
        if (!m.startedAt) { m.startedAt = new Date(); await m.save(); }
        socketAudit(socket, 'meeting_joined', m);
        if (first) toAdmins(people(m).filter((a) => a !== String(socket.admin._id)), 'meeting:live', { ...summary(m), by: socket.admin.name });
        roomState(id);
        ack({ me: socket.id, peers });
      } catch (err) {
        ack({ error: 'Could not join the meeting.' });
      }
    });
    socket.on('mt:signal', ({ id, to, data } = {}) => {
      const room = rooms.get(String(id));
      if (!room?.has(socket.id) || !room.has(to)) return; // only between people in the same room
      nsp.to(to).emit('mt:signal', { id: String(id), from: socket.id, data });
    });
    socket.on('mt:media', ({ id, cam, mic } = {}) => {
      const p = rooms.get(String(id))?.get(socket.id);
      if (!p) return;
      p.cam = !!cam; p.mic = !!mic;
      roomState(id);
    });
    socket.on('mt:leave', ({ id } = {}) => { leaveRoom(socket, id); joined.delete(String(id)); });
    socket.on('disconnect', () => joined.forEach((id) => leaveRoom(socket, id, 'disconnected')));
  });

  setInterval(remindDue, 60000).unref();
}

// "Starting soon" pop-up, 10 minutes before
async function remindDue() {
  try {
    const due = await Meeting.find({ status: 'scheduled', reminderSent: false, startsAt: { $lte: new Date(Date.now() + REMIND_BEFORE_MS), $gte: new Date(Date.now() - 60000) } });
    for (const m of due) {
      m.reminderSent = true;
      await m.save();
      toAdmins(people(m), 'meeting:soon', summary(m));
    }
  } catch (err) { console.error('meeting reminders:', err.message); }
}

module.exports = { router, setupSocket, remindDue, meetingEmail, _rooms: rooms };
