const config = require('../config/env');
const { AppError, sendSuccess } = require('../utils/errors');
const { authorizeStudentProfileAccess } = require('./assessmentController');
const {
  resolveStudentAcademicContext,
  authorizeDocumentForStudent
} = require('../services/tutor/tutorRetrievalService');
const { interpretCnvProfileForTutor } = require('../services/tutor/tutorPersonalizationService');
const { buildTutorTurnContext } = require('../services/tutor/tutorContextService');
const { generateTutorReply } = require('../services/tutor/groqTutorService');
const { transcribeTutorSpeech } = require('../services/tutor/sarvamSTTService');
const { synthesizeTutorSpeech } = require('../services/tutor/sarvamTTSService');
const {
  createOrResumeConversation,
  listStudentConversations,
  getOwnedConversation,
  deleteOwnedConversation,
  recordTutorTurn,
  recordComprehensionFeedback,
  getTutorLearningInsights
} = require('../services/tutor/tutorConversationService');

function validateQuestionInput(rawQuestion) {
  const clean = String(rawQuestion || '').trim();
  if (!clean) {
    throw new AppError('Please enter or speak a question for your tutor.', 400, 'EMPTY_TUTOR_QUESTION');
  }
  if (clean.length > 2000) {
    throw new AppError('Question must be 2000 characters or fewer.', 400, 'QUESTION_TOO_LONG');
  }
  return clean;
}

async function getTutorContextOverview(req, res, next) {
  try {
    const studentUserId = req.auth.user._id;
    const studentContext = await resolveStudentAcademicContext(studentUserId);
    const cnvSummary = interpretCnvProfileForTutor(studentContext.cnvProfile);

    return sendSuccess(res, 200, {
      student: {
        fullName: studentContext.fullName,
        gradeOrLevel: studentContext.gradeOrLevel,
        studentType: studentContext.studentType,
        boardOrCurriculum: studentContext.boardOrCurriculum,
        preferredLanguage: studentContext.preferredLanguage,
        subjects: studentContext.subjects
      },
      chapters: studentContext.chapters,
      learningSupportMode: {
        assessmentCompleted: cnvSummary.available,
        preferredModality: cnvSummary.preferredModality,
        accessibilityPreferences: cnvSummary.accessibilityPreferences,
        focusAreasCount: cnvSummary.activeSupports.length,
        note: 'Tutor adapts teaching style automatically using your SAARTH learning profile.'
      },
      capabilities: {
        llmModel: config.tutorAi.groqModel,
        llmConfigured: config.tutorAi.isConfigured,
        voiceConfigured: config.sarvam.isConfigured,
        sttModel: config.sarvam.sttModel,
        ttsModel: config.sarvam.ttsModel,
        supportedLanguages: ['en', 'hi', 'hinglish', 'kn', 'ta', 'te', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ur']
      }
    });
  } catch (err) {
    next(err);
  }
}

async function listConversations(req, res, next) {
  try {
    const conversations = await listStudentConversations(req.auth.user._id);
    return sendSuccess(res, 200, { conversations });
  } catch (err) {
    next(err);
  }
}

async function createConversation(req, res, next) {
  try {
    const studentContext = await resolveStudentAcademicContext(req.auth.user._id);
    const {
      documentId = null,
      subtopicId = null,
      blockId = null,
      blockFormat = null,
      conceptId = null,
      subject = null,
      title = null,
      reuseExisting = true
    } = req.body || {};

    let chapterTitle = null;
    let subtopicTitle = null;
    if (documentId) {
      await authorizeDocumentForStudent(studentContext, documentId);
      const ch = studentContext.chapters.find((c) => c.documentId === String(documentId));
      chapterTitle = ch?.title || null;
      if (subtopicId) {
        const sub = (ch?.subtopics || []).find((s) => s.subtopicId === subtopicId);
        subtopicTitle = sub?.title || null;
      }
    }

    const conversation = await createOrResumeConversation({
      studentContext,
      documentId,
      subtopicId,
      blockId,
      blockFormat,
      conceptId,
      chapterTitle,
      subtopicTitle,
      subject,
      title,
      reuseLatestForSubtopic: reuseExisting !== false
    });

    return sendSuccess(res, 201, { conversation });
  } catch (err) {
    next(err);
  }
}

async function getConversation(req, res, next) {
  try {
    const conversation = await getOwnedConversation(req.auth.user._id, req.params.conversationId);
    return sendSuccess(res, 200, { conversation });
  } catch (err) {
    next(err);
  }
}

async function deleteConversation(req, res, next) {
  try {
    const result = await deleteOwnedConversation(req.auth.user._id, req.params.conversationId);
    return sendSuccess(res, 200, result, 'Conversation deleted.');
  } catch (err) {
    next(err);
  }
}

async function chatWithTutor(req, res, next) {
  try {
    const studentUserId = req.auth.user._id;
    const {
      conversationId = null,
      question = '',
      documentId = null,
      subtopicId = null,
      blockId = null,
      conceptId = null,
      language = 'auto',
      inputModality = 'text',
      rawTranscript = null,
      allowExternalApi = true
    } = req.body || {};

    const cleanQuestion = validateQuestionInput(question);
    let conversation = conversationId
      ? await getOwnedConversation(studentUserId, conversationId)
      : null;

    const context = await buildTutorTurnContext({
      studentUserId,
      conversation,
      documentId,
      subtopicId,
      blockId,
      conceptId,
      question: cleanQuestion,
      explicitLanguage: language
    });

    if (!conversation) {
      conversation = await createOrResumeConversation({
        studentContext: context.studentContext,
        documentId: context.grounded.targetDocument?.documentId || null,
        subtopicId: context.grounded.activeSubtopic?.subtopicId || null,
        blockId: context.grounded.activeBlock?.blockId || null,
        blockFormat: context.grounded.activeBlock?.format || null,
        conceptId: context.grounded.primaryConcepts?.[0]?.conceptId || null,
        chapterTitle: context.grounded.targetDocument?.title || null,
        subtopicTitle: context.grounded.activeSubtopic?.title || null,
        subject: context.grounded.targetDocument?.subject || context.studentContext.subjects?.[0] || null,
        reuseLatestForSubtopic: Boolean(context.grounded.targetDocument && context.grounded.activeSubtopic)
      });
    }

    const tutorReply = await generateTutorReply({
      context,
      question: cleanQuestion,
      allowExternalApi: allowExternalApi !== false
    });

    const { studentMsg, tutorMsg } = await recordTutorTurn({
      conversation,
      studentText: cleanQuestion,
      rawTranscript,
      inputModality,
      tutorReply,
      context
    });

    return sendSuccess(res, 200, {
      conversationId: conversation.conversationId,
      title: conversation.title,
      contextBinding: conversation.contextBinding,
      studentMessage: studentMsg,
      tutorMessage: tutorMsg,
      reply: tutorReply
    });
  } catch (err) {
    next(err);
  }
}

/**
 * SSE streaming endpoint for Groq Qwen tutor responses.
 * Emits: event: meta -> event: delta -> event: done (or event: error).
 */
async function streamChatWithTutor(req, res, next) {
  try {
    const studentUserId = req.auth.user._id;
    const {
      conversationId = null,
      question = '',
      documentId = null,
      subtopicId = null,
      blockId = null,
      conceptId = null,
      language = 'auto',
      inputModality = 'text',
      rawTranscript = null,
      allowExternalApi = true
    } = req.body || {};

    const cleanQuestion = validateQuestionInput(question);
    let conversation = conversationId
      ? await getOwnedConversation(studentUserId, conversationId)
      : null;

    const context = await buildTutorTurnContext({
      studentUserId,
      conversation,
      documentId,
      subtopicId,
      blockId,
      conceptId,
      question: cleanQuestion,
      explicitLanguage: language
    });

    if (!conversation) {
      conversation = await createOrResumeConversation({
        studentContext: context.studentContext,
        documentId: context.grounded.targetDocument?.documentId || null,
        subtopicId: context.grounded.activeSubtopic?.subtopicId || null,
        blockId: context.grounded.activeBlock?.blockId || null,
        blockFormat: context.grounded.activeBlock?.format || null,
        conceptId: context.grounded.primaryConcepts?.[0]?.conceptId || null,
        chapterTitle: context.grounded.targetDocument?.title || null,
        subtopicTitle: context.grounded.activeSubtopic?.title || null,
        subject: context.grounded.targetDocument?.subject || context.studentContext.subjects?.[0] || null,
        reuseLatestForSubtopic: Boolean(context.grounded.targetDocument && context.grounded.activeSubtopic)
      });
    }

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event, payload) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    writeEvent('meta', {
      conversationId: conversation.conversationId,
      strategy: context.strategyDecision.strategy,
      language: context.targetLanguage,
      scopeLevel: context.scopeDecision.scopeLevel
    });

    const tutorReply = await generateTutorReply({
      context,
      question: cleanQuestion,
      allowExternalApi: allowExternalApi !== false,
      onToken: (delta) => writeEvent('delta', { delta })
    });

    if (clientClosed || res.writableEnded) {
      return res.end();
    }

    const { studentMsg, tutorMsg } = await recordTutorTurn({
      conversation,
      studentText: cleanQuestion,
      rawTranscript,
      inputModality,
      tutorReply,
      context
    });

    writeEvent('done', {
      conversationId: conversation.conversationId,
      title: conversation.title,
      contextBinding: conversation.contextBinding,
      studentMessage: studentMsg,
      tutorMessage: tutorMsg,
      reply: tutorReply
    });
    res.end();
  } catch (err) {
    if (!res.headersSent) return next(err);
    if (!res.writableEnded) {
      res.write(`event: error\ndata: ${JSON.stringify({ message: err.message || 'Streaming error.' })}\n\n`);
      res.end();
    }
  }
}

async function transcribeVoice(req, res, next) {
  try {
    if (!req.file || !req.file.buffer) {
      throw new AppError('Audio recording file is required.', 400, 'MISSING_AUDIO');
    }
    const { language = 'unknown', durationSec = null } = req.body || {};
    const result = await transcribeTutorSpeech({
      fileBuffer: req.file.buffer,
      filename: req.file.originalname || 'tutor_voice.webm',
      mimeType: req.file.mimetype || 'audio/webm',
      language,
      durationSec
    });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
}

async function synthesizeVoice(req, res, next) {
  try {
    const { text = '', language = 'en', pace = 1.0 } = req.body || {};
    const result = await synthesizeTutorSpeech({ text, language, pace });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
}

async function submitComprehensionFeedback(req, res, next) {
  try {
    const { understood = true, conceptIds = [] } = req.body || {};
    const result = await recordComprehensionFeedback({
      studentUserId: req.auth.user._id,
      conversationId: req.params.conversationId,
      understood: Boolean(understood),
      conceptIds: Array.isArray(conceptIds) ? conceptIds : []
    });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
}

async function getAnalyticsSummary(req, res, next) {
  try {
    const targetStudentId = req.params.studentId || String(req.auth.user._id);
    await authorizeStudentProfileAccess(req, targetStudentId);
    const summary = await getTutorLearningInsights(targetStudentId);
    return sendSuccess(res, 200, {
      studentId: String(targetStudentId),
      ...summary
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getTutorContextOverview,
  listConversations,
  createConversation,
  getConversation,
  deleteConversation,
  chatWithTutor,
  streamChatWithTutor,
  transcribeVoice,
  synthesizeVoice,
  submitComprehensionFeedback,
  getAnalyticsSummary
};
