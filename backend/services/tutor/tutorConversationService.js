const crypto = require('crypto');
const mongoose = require('mongoose');
const TutorConversation = require('../../models/TutorConversation');
const TutorLearningEvent = require('../../models/TutorLearningEvent');
const { AppError } = require('../../utils/errors');

function makeConversationId() {
  return `tut_${crypto.randomBytes(8).toString('hex')}`;
}

function makeMessageId(prefix = 'msg') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

async function createOrResumeConversation({
  studentContext,
  documentId = null,
  subtopicId = null,
  blockId = null,
  blockFormat = null,
  conceptId = null,
  chapterTitle = null,
  subtopicTitle = null,
  subject = null,
  title = null,
  reuseLatestForSubtopic = true
}) {
  const mode = subtopicId ? 'subtopic' : (documentId ? 'chapter' : 'subject_general');

  if (reuseLatestForSubtopic && documentId && subtopicId) {
    const existing = await TutorConversation.findOne({
      studentId: studentContext.studentId,
      status: 'active',
      'contextBinding.documentId': documentId,
      'contextBinding.subtopicId': subtopicId
    }).sort({ updatedAt: -1 });
    if (existing) {
      if (blockId && existing.contextBinding.activeBlockId !== blockId) {
        existing.contextBinding.activeBlockId = blockId;
        existing.contextBinding.activeBlockFormat = blockFormat || existing.contextBinding.activeBlockFormat;
        await existing.save();
      }
      return existing;
    }
  }

  const defaultTitle = subtopicTitle
    ? `${subtopicTitle}`
    : (chapterTitle ? `${chapterTitle}` : 'New Chat');

  return TutorConversation.create({
    conversationId: makeConversationId(),
    studentId: studentContext.studentId,
    institutionId: studentContext.primaryInstitutionId || null,
    title: String(title || defaultTitle).slice(0, 180),
    mode,
    contextBinding: {
      documentId: documentId || null,
      chapterTitle: chapterTitle || null,
      subtopicId: subtopicId || null,
      subtopicTitle: subtopicTitle || null,
      activeBlockId: blockId || null,
      activeBlockFormat: blockFormat || null,
      activeConceptIds: conceptId ? [conceptId] : [],
      subject: subject || studentContext.subjects?.[0] || null,
      gradeOrLevel: studentContext.gradeOrLevel || null
    },
    preferredLanguage: studentContext.preferredLanguage || 'en',
    lastDetectedLanguage: studentContext.preferredLanguage || 'en'
  });
}

async function listStudentConversations(studentUserId) {
  return TutorConversation.find({
    studentId: studentUserId,
    status: 'active'
  })
    .select('conversationId title mode contextBinding preferredLanguage lastDetectedLanguage updatedAt createdAt messages')
    .sort({ updatedAt: -1 })
    .limit(30)
    .lean()
    .then((rows) => rows.map((r) => ({
      conversationId: r.conversationId,
      title: r.title,
      mode: r.mode,
      contextBinding: r.contextBinding,
      preferredLanguage: r.preferredLanguage,
      lastDetectedLanguage: r.lastDetectedLanguage,
      messageCount: (r.messages || []).length,
      lastMessagePreview: r.messages?.length ? String(r.messages[r.messages.length - 1].text || '').slice(0, 120) : '',
      updatedAt: r.updatedAt,
      createdAt: r.createdAt
    })));
}

async function getOwnedConversation(studentUserId, conversationId, { allowMissing = false } = {}) {
  if (!conversationId) return null;
  const conv = await TutorConversation.findOne({ conversationId, status: 'active' });
  if (!conv) {
    if (allowMissing) return null;
    throw new AppError('Tutor conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
  }
  if (String(conv.studentId) !== String(studentUserId)) {
    throw new AppError('Access denied to another student’s tutor conversation.', 403, 'CONVERSATION_FORBIDDEN');
  }
  return conv;
}

async function deleteOwnedConversation(studentUserId, conversationId) {
  const conv = await getOwnedConversation(studentUserId, conversationId);
  conv.status = 'archived';
  await conv.save();
  return { conversationId: conv.conversationId, archived: true };
}

function classifyLearningEventType(tutorReply, strategyDecision) {
  if (tutorReply.response_type === 'redirection') return 'scope_redirection';
  if (tutorReply.recommended_block?.blockId) return 'alternative_block_suggested';
  if (strategyDecision?.studentRequestedAdaptation) return 'strategy_switch';
  if (tutorReply.response_type === 'problem_solution') return 'problem_attempt';
  return 'concept_question';
}

async function recordTutorTurn({
  conversation,
  studentText,
  rawTranscript = null,
  inputModality = 'text',
  tutorReply,
  context
}) {
  const { grounded, strategyDecision, targetLanguage, studentContext } = context;

  const studentMsg = {
    messageId: makeMessageId('stu'),
    role: 'student',
    text: String(studentText || '').trim(),
    rawTranscript: rawTranscript ? String(rawTranscript).trim() : null,
    inputModality: inputModality === 'voice' ? 'voice' : 'text',
    language: targetLanguage,
    conceptIds: tutorReply.concept_ids || [],
    voiceText: '',
    createdAt: new Date()
  };

  const tutorMsg = {
    messageId: makeMessageId('tut'),
    role: 'tutor',
    text: tutorReply.message,
    rawTranscript: null,
    inputModality: 'text',
    language: tutorReply.language || targetLanguage,
    conceptIds: tutorReply.concept_ids || [],
    voiceText: tutorReply.voice_text || tutorReply.message,
    structuredResponse: {
      responseType: tutorReply.response_type,
      conceptIds: tutorReply.concept_ids || [],
      steps: tutorReply.steps || [],
      formulas: tutorReply.formulas || [],
      examples: tutorReply.examples || [],
      checkUnderstanding: tutorReply.check_understanding || null,
      sourceReferences: tutorReply.source_references || [],
      suggestedFollowUp: tutorReply.suggested_follow_up || null,
      recommendedBlock: tutorReply.recommended_block || null,
      adaptationStrategy: tutorReply.adaptation_strategy || strategyDecision.strategy,
      scopeLevel: tutorReply.scope_level || 'level_1_current',
      beyondCurrentSyllabus: Boolean(tutorReply.beyond_current_syllabus),
      fallbackUsed: Boolean(tutorReply.fallback_used),
      providerError: tutorReply.provider_error || null
    },
    createdAt: new Date()
  };

  conversation.messages.push(studentMsg, tutorMsg);
  conversation.lastDetectedLanguage = targetLanguage;

  if (conversation.messages.length === 2 && (conversation.mode === 'subject_general' || conversation.title === 'New Chat')) {
    conversation.title = String(studentText).trim().slice(0, 56) || conversation.title;
  }

  // Update pedagogical signals cleanly
  const strat = tutorReply.adaptation_strategy || strategyDecision.strategy;
  conversation.learningSignals.lastStrategiesUsed = [
    ...(conversation.learningSignals.lastStrategiesUsed || []),
    strat
  ].slice(-6);

  if (strategyDecision.studentRequestedAdaptation && tutorReply.concept_ids?.length) {
    conversation.learningSignals.struggledConceptIds = [
      ...new Set([...(conversation.learningSignals.struggledConceptIds || []), ...tutorReply.concept_ids])
    ].slice(-20);
  }

  if (tutorReply.recommended_block?.blockId) {
    conversation.learningSignals.recommendedBlockIds = [
      ...new Set([...(conversation.learningSignals.recommendedBlockIds || []), tutorReply.recommended_block.blockId])
    ].slice(-12);
  }

  // Keep doc/subtopic context up to date if started from general chat
  if (!conversation.contextBinding.documentId && grounded.targetDocument?.documentId) {
    conversation.contextBinding.documentId = grounded.targetDocument.documentId;
    conversation.contextBinding.chapterTitle = grounded.targetDocument.title;
    conversation.contextBinding.subject = grounded.targetDocument.subject || conversation.contextBinding.subject;
  }
  if (!conversation.contextBinding.subtopicId && grounded.activeSubtopic?.subtopicId) {
    conversation.contextBinding.subtopicId = grounded.activeSubtopic.subtopicId;
    conversation.contextBinding.subtopicTitle = grounded.activeSubtopic.title;
  }

  await conversation.save();

  // Phase 4: Record non-diagnostic concept-level TutorLearningEvent (never touches CNVProfile scores)
  await TutorLearningEvent.create({
    studentId: studentContext.studentId,
    institutionId: studentContext.primaryInstitutionId || null,
    conversationId: conversation.conversationId,
    documentId: conversation.contextBinding?.documentId || null,
    subtopicId: conversation.contextBinding?.subtopicId || null,
    conceptIds: tutorReply.concept_ids || [],
    eventType: classifyLearningEventType(tutorReply, strategyDecision),
    adaptationStrategy: strat,
    detectedDifficulty: Boolean(strategyDecision.studentRequestedAdaptation),
    comprehensionOutcome: 'pending',
    inputModality: inputModality === 'voice' ? 'voice' : 'text',
    language: targetLanguage,
    scopeLevel: tutorReply.scope_level || 'level_1_current',
    metadata: {
      summary: String(studentText || '').slice(0, 140),
      recommendedBlockId: tutorReply.recommended_block?.blockId || null,
      recommendedFormat: tutorReply.recommended_block?.format || null
    }
  });

  return { studentMsg, tutorMsg };
}

async function recordComprehensionFeedback({ studentUserId, conversationId, understood, conceptIds = [] }) {
  const conv = await getOwnedConversation(studentUserId, conversationId);
  const lastTutorMsg = [...(conv.messages || [])].reverse().find((m) => m.role === 'tutor');
  const strat = lastTutorMsg?.structuredResponse?.adaptationStrategy || 'step_by_step';
  const targetConcepts = conceptIds.length ? conceptIds.map(String) : (lastTutorMsg?.conceptIds || []);

  if (understood) {
    conv.learningSignals.helpfulStrategies = [...new Set([...(conv.learningSignals.helpfulStrategies || []), strat])].slice(-12);
    conv.learningSignals.masteredConceptIds = [...new Set([...(conv.learningSignals.masteredConceptIds || []), ...targetConcepts])].slice(-25);
  } else {
    conv.learningSignals.struggledConceptIds = [...new Set([...(conv.learningSignals.struggledConceptIds || []), ...targetConcepts])].slice(-25);
  }
  await conv.save();

  await TutorLearningEvent.create({
    studentId: studentUserId,
    institutionId: conv.institutionId || null,
    conversationId: conv.conversationId,
    documentId: conv.contextBinding?.documentId || null,
    subtopicId: conv.contextBinding?.subtopicId || null,
    conceptIds: targetConcepts,
    eventType: 'comprehension_check_response',
    adaptationStrategy: strat,
    detectedDifficulty: !understood,
    comprehensionOutcome: understood ? 'understood' : 'needs_review',
    metadata: { summary: understood ? 'Student confirmed understanding.' : 'Student requested further support.' }
  });

  return {
    conversationId: conv.conversationId,
    understood: Boolean(understood),
    helpfulStrategies: conv.learningSignals.helpfulStrategies,
    struggledConceptIds: conv.learningSignals.struggledConceptIds
  };
}

/**
 * Phase 4: Concept-level learning insights derived from TutorLearningEvent (never returns private raw transcripts to teachers/parents,
 * and never modifies CNV assessment scores).
 */
async function getTutorLearningInsights(studentUserId) {
  const objId = new mongoose.Types.ObjectId(String(studentUserId));
  const events = await TutorLearningEvent.find({ studentId: objId })
    .sort({ createdAt: -1 })
    .limit(120)
    .lean();

  const conceptStatsMap = new Map();
  const strategyCounts = new Map();
  let totalInteractions = 0;
  let clarificationRequests = 0;
  let voiceTurns = 0;

  for (const ev of events) {
    if (ev.eventType !== 'comprehension_check_response') totalInteractions += 1;
    if (ev.detectedDifficulty) clarificationRequests += 1;
    if (ev.inputModality === 'voice') voiceTurns += 1;
    if (ev.adaptationStrategy) {
      strategyCounts.set(ev.adaptationStrategy, (strategyCounts.get(ev.adaptationStrategy) || 0) + 1);
    }
    for (const cid of (ev.conceptIds || [])) {
      const cur = conceptStatsMap.get(cid) || { conceptId: cid, interactions: 0, difficultySignals: 0, understoodSignals: 0, strategiesUsed: new Set() };
      cur.interactions += 1;
      if (ev.detectedDifficulty) cur.difficultySignals += 1;
      if (ev.comprehensionOutcome === 'understood') cur.understoodSignals += 1;
      if (ev.adaptationStrategy) cur.strategiesUsed.add(ev.adaptationStrategy);
      conceptStatsMap.set(cid, cur);
    }
  }

  return {
    totalInteractions,
    clarificationRequests,
    voiceTurns,
    conceptsNeedingExtraSupport: [...conceptStatsMap.values()]
      .filter((c) => c.difficultySignals > c.understoodSignals)
      .sort((a, b) => b.difficultySignals - a.difficultySignals)
      .slice(0, 10)
      .map((c) => ({
        conceptId: c.conceptId,
        interactions: c.interactions,
        difficultySignals: c.difficultySignals,
        understoodSignals: c.understoodSignals,
        strategiesUsed: [...c.strategiesUsed]
      })),
    conceptActivity: [...conceptStatsMap.values()]
      .slice(0, 15)
      .map((c) => ({
        conceptId: c.conceptId,
        interactions: c.interactions,
        difficultySignals: c.difficultySignals,
        understoodSignals: c.understoodSignals
      })),
    topAdaptationStrategies: [...strategyCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([strategy, count]) => ({ strategy, count }))
  };
}

module.exports = {
  createOrResumeConversation,
  listStudentConversations,
  getOwnedConversation,
  deleteOwnedConversation,
  recordTutorTurn,
  recordComprehensionFeedback,
  getTutorLearningInsights
};
