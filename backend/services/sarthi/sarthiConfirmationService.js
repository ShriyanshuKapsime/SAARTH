const crypto = require('crypto');
const config = require('../../config/env');
const { AppError } = require('../../utils/errors');
const { logAudit } = require('../auditService');

function makeConfirmId() {
  return `scfm_${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Creates a single-use, session-bound, role-bound Category 3 pending confirmation.
 */
async function createPendingConfirmation({ sessionDoc, toolName, args, uiAction = null, previewTitle, impactSummary, activeRole }) {
  const now = Date.now();
  const ttl = config.sarthi.confirmationTtlMs || 180000;
  const confirmId = makeConfirmId();

  // Prune expired confirmations cleanly
  sessionDoc.pendingConfirmations = (sessionDoc.pendingConfirmations || []).filter(
    (p) => !p.consumed && new Date(p.expiresAt).getTime() > now
  ).slice(-5);

  const entry = {
    confirmId,
    toolName,
    args: args || {},
    uiAction,
    previewTitle,
    impactSummary,
    roleAtCreation: activeRole,
    createdAt: new Date(now),
    expiresAt: new Date(now + ttl),
    consumed: false
  };
  sessionDoc.pendingConfirmations.push(entry);
  await sessionDoc.save();

  return {
    confirmId,
    previewTitle,
    impactSummary,
    expiresAt: entry.expiresAt
  };
}

/**
 * Validates, marks consumed atomically/idempotently, and checks role & expiry before execution.
 */
async function consumePendingConfirmation({ sessionDoc, confirmId, activeRole, userId, req = null }) {
  const list = sessionDoc.pendingConfirmations || [];
  const item = confirmId
    ? list.find((p) => p.confirmId === confirmId)
    : [...list].reverse().find((p) => !p.consumed);

  if (!item) {
    throw new AppError('No matching pending Sarthi action found to confirm.', 404, 'CONFIRMATION_NOT_FOUND');
  }
  if (item.consumed) {
    throw new AppError('This confirmation was already processed.', 409, 'CONFIRMATION_ALREADY_CONSUMED');
  }
  if (item.roleAtCreation !== activeRole) {
    throw new AppError('Confirmation invalid for current active role.', 403, 'CONFIRMATION_ROLE_MISMATCH');
  }
  if (new Date(item.expiresAt).getTime() <= Date.now()) {
    item.consumed = true;
    await sessionDoc.save();
    throw new AppError('Confirmation expired before approval. Please issue the request again.', 410, 'CONFIRMATION_EXPIRED');
  }

  item.consumed = true;
  await sessionDoc.save();

  await logAudit({
    userId,
    eventType: 'SARTHI_CONFIRMED_ACTION',
    actorRole: activeRole,
    details: { confirmId: item.confirmId, toolName: item.toolName, activeRole },
    req
  }).catch(() => {});

  return item;
}

module.exports = {
  createPendingConfirmation,
  consumePendingConfirmation
};
