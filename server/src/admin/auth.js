const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const AuditLog = require('../models/AuditLog');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const ADMIN_SESSION = '2h';

// Short-lived token that only proves "finished the password step" (never grants access)
const signTicket = (adminId, stage) => jwt.sign({ a: String(adminId), stage }, SECRET, { expiresIn: '10m', audience: 'admin-login' });
const readTicket = (t, stage) => {
  const p = jwt.verify(String(t || ''), SECRET, { audience: 'admin-login' });
  if (p.stage !== stage) throw new Error('wrong stage');
  return p.a;
};

const signAdmin = (admin) =>
  jwt.sign({ a: String(admin._id), sv: admin.sessionVersion, role: admin.role }, SECRET, { expiresIn: ADMIN_SESSION, audience: 'admin' });

async function adminFromToken(token) {
  const p = jwt.verify(String(token || ''), SECRET, { audience: 'admin' });
  const admin = await Admin.findById(p.a);
  if (!admin || !admin.active || admin.sessionVersion !== p.sv) throw new Error('revoked');
  return admin;
}

async function requireAdmin(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    req.admin = await adminFromToken(h.startsWith('Bearer ') ? h.slice(7) : '');
    next();
  } catch {
    res.status(401).json({ error: 'Admin session expired. Please log in again.' });
  }
}

// owner > admin > moderator
const RANK = { moderator: 1, admin: 2, owner: 3 };
const requireRole = (role) => (req, res, next) =>
  RANK[req.admin?.role] >= RANK[role] ? next() : res.status(403).json({ error: `Only ${role}s can do this.` });

async function audit(req, action, targetType, targetId, details) {
  try {
    await AuditLog.create({
      admin: req.admin?._id,
      adminEmail: req.admin?.email || details?.email,
      action,
      targetType,
      targetId: targetId ? String(targetId) : undefined,
      details,
      ip: req.ip,
    });
  } catch (err) {
    console.error('audit log failed:', err.message);
  }
}

module.exports = { signTicket, readTicket, signAdmin, adminFromToken, requireAdmin, requireRole, audit, RANK };
