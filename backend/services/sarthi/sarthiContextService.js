const crypto = require('crypto');
const SarthiSession = require('../../models/SarthiSession');
const UserProfile = require('../../models/UserProfile');
const { sanitizeScreenContext } = require('./sarthiScreenContextService');

function makeSarthiSessionId() {
  return `sarthi_${crypto.randomBytes(6).toString('hex')}`;
}

async function getOrCreateSarthiSession({ userId, activeRole, institutionId = null }) {
  let doc = await SarthiSession.findOne({ userId, role: activeRole });
  if (!doc) {
    const prof = await UserProfile.findOne({ userId }).select('preferredLanguage').lean();
    doc = await SarthiSession.create({
      sessionId: makeSarthiSessionId(),
      userId,
      role: activeRole,
      institutionId: institutionId || null,
      preferredLanguage: prof?.preferredLanguage || 'en',
      turns: [],
      pendingConfirmations: []
    });
  }
  return doc;
}

async function updateSessionScreenContext({ userId, activeRole, rawScreenContext }) {
  const doc = await getOrCreateSarthiSession({ userId, activeRole });
  doc.screenSnapshot = sanitizeScreenContext(rawScreenContext, activeRole);
  doc.screenUpdatedAt = new Date();
  await doc.save();
  return doc;
}

async function appendSarthiTurns(doc, entries = []) {
  for (const e of entries) {
    doc.turns.push({
      role: e.role,
      text: String(e.text || '').slice(0, 4000),
      language: e.language || 'en',
      toolName: e.toolName || null,
      toolSuccess: e.toolSuccess ?? null,
      uiActions: Array.isArray(e.uiActions) ? e.uiActions.slice(0, 4) : [],
      at: new Date()
    });
  }
  if (doc.turns.length > 24) {
    doc.turns = doc.turns.slice(-24);
  }
  await doc.save();
  return doc;
}

async function clearSarthiSession({ userId, activeRole }) {
  const doc = await getOrCreateSarthiSession({ userId, activeRole });
  doc.turns = [];
  doc.pendingConfirmations = [];
  await doc.save();
  return doc;
}

module.exports = {
  getOrCreateSarthiSession,
  updateSessionScreenContext,
  appendSarthiTurns,
  clearSarthiSession
};
