const AuditLog = require('../models/AuditLog');

async function logAudit({ userId = null, eventType, actorRole = null, req = null, details = {} }) {
  try {
    await AuditLog.create({
      userId,
      eventType,
      actorRole,
      ipAddress: req ? (req.ip || req.socket?.remoteAddress || '') : '',
      userAgent: req ? (req.get('user-agent') || '').slice(0, 250) : '',
      details
    });
  } catch (err) {
    console.error('[AUDIT_LOG_ERROR]', err.message);
  }
}

module.exports = { logAudit };
