const sarvamVoice = require('../services/sarthi/sarvamVoiceService');
const sarthiContext = require('../services/sarthi/sarthiContextService');
const sarthiOrchestrator = require('../services/sarthi/sarthiOrchestrator');
const { executeAuthorizedTool, getToolsForRole } = require('../services/sarthi/sarthiToolRegistry');
const { createPendingConfirmation } = require('../services/sarthi/sarthiConfirmationService');
const { AppError, sendSuccess } = require('../utils/errors');

exports.transcribeVoice = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      throw new AppError('Audio file is required under field "audio".', 400, 'EMPTY_AUDIO');
    }
    const result = await sarvamVoice.transcribeAgentSpeech({
      fileBuffer: req.file.buffer,
      filename: req.file.originalname || 'sarthi_voice.webm',
      mimeType: req.file.mimetype || 'audio/webm',
      language: req.body?.language || 'unknown',
      durationSec: req.body?.durationSec ? Number(req.body.durationSec) : null
    });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
};

exports.speakResponse = async (req, res, next) => {
  try {
    const { text, language = 'en', pace = 1.0 } = req.body || {};
    const result = await sarvamVoice.synthesizeAgentSpeech({ text, language, pace });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
};

exports.syncScreenContext = async (req, res, next) => {
  try {
    const session = await sarthiContext.updateSessionScreenContext({
      userId: req.auth.user._id,
      activeRole: req.auth.activeRole,
      rawScreenContext: req.body?.screenContext || req.body || {}
    });
    return sendSuccess(res, 200, {
      sessionId: session.sessionId,
      screenUpdatedAt: session.screenUpdatedAt,
      activeSection: session.screenSnapshot?.activeSection || '',
      elementsCount: (session.screenSnapshot?.interactiveElements || []).length
    });
  } catch (err) {
    next(err);
  }
};

exports.getSession = async (req, res, next) => {
  try {
    const doc = await sarthiContext.getOrCreateSarthiSession({
      userId: req.auth.user._id,
      activeRole: req.auth.activeRole
    });
    return sendSuccess(res, 200, {
      sessionId: doc.sessionId,
      role: doc.role,
      preferredLanguage: doc.preferredLanguage,
      availableTools: getToolsForRole(req.auth.activeRole),
      screenSnapshot: doc.screenSnapshot,
      turns: doc.turns || [],
      pendingConfirmations: (doc.pendingConfirmations || []).filter((p) => !p.consumed && new Date(p.expiresAt).getTime() > Date.now())
    });
  } catch (err) {
    next(err);
  }
};

exports.clearSession = async (req, res, next) => {
  try {
    const doc = await sarthiContext.clearSarthiSession({
      userId: req.auth.user._id,
      activeRole: req.auth.activeRole
    });
    return sendSuccess(res, 200, { sessionId: doc.sessionId, cleared: true });
  } catch (err) {
    next(err);
  }
};

exports.sendAgentMessage = async (req, res, next) => {
  try {
    const { message, screenContext = null, imageDataUrl = null, language = 'auto', allowExternalApi = true } = req.body || {};
    if (!message || String(message).trim().length === 0) {
      throw new AppError('Message or spoken transcript is required.', 400, 'EMPTY_MESSAGE');
    }

    const result = await sarthiOrchestrator.processSarthiMessage({
      user: req.auth.user,
      activeRole: req.auth.activeRole,
      message: String(message).trim(),
      rawScreenContext: screenContext,
      imageDataUrl,
      explicitLanguage: language,
      allowExternalApi: allowExternalApi !== false
    });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
};

exports.executeToolDirect = async (req, res, next) => {
  try {
    const { toolName, args = {}, allowExternalApi = true, language = 'auto' } = req.body || {};
    if (!toolName) {
      throw new AppError('toolName is required.', 400, 'TOOL_NAME_REQUIRED');
    }
    const sessionDoc = await sarthiContext.getOrCreateSarthiSession({
      userId: req.auth.user._id,
      activeRole: req.auth.activeRole
    });
    const result = await executeAuthorizedTool({
      toolName,
      args,
      user: req.auth.user,
      activeRole: req.auth.activeRole,
      screenSnapshot: sessionDoc.screenSnapshot || {},
      confirmed: false,
      allowExternalApi: allowExternalApi !== false,
      language
    });

    if (result?.requiresConfirmation) {
      const pending = await createPendingConfirmation({
        sessionDoc,
        toolName,
        args: result.args || args,
        uiAction: result.uiAction || null,
        previewTitle: result.previewTitle,
        impactSummary: result.impactSummary,
        activeRole: req.auth.activeRole
      });
      return sendSuccess(res, 200, { status: 'awaiting_confirmation', confirmation: pending });
    }

    return sendSuccess(res, 200, { status: 'completed', result });
  } catch (err) {
    next(err);
  }
};

exports.confirmAgentAction = async (req, res, next) => {
  try {
    const { confirmId, approve = true } = req.body || {};
    const result = await sarthiOrchestrator.confirmAndExecuteSarthiAction({
      user: req.auth.user,
      activeRole: req.auth.activeRole,
      confirmId,
      approve: Boolean(approve),
      req
    });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
};
