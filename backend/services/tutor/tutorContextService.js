const {
  resolveStudentAcademicContext,
  classifyAcademicScope,
  retrieveGroundedLearningContext
} = require('./tutorRetrievalService');
const {
  interpretCnvProfileForTutor,
  selectTeachingStrategy,
  recommendAlternativeBlock
} = require('./tutorPersonalizationService');
const { detectScriptLanguage, detectRequestedLanguage, normalizeLanguageCode } = require('../voice/sarvamVoiceService');

const HINGLISH_MARKER_RE = /\b(samajh|samjhao|nahi|nahin|kya|kyun|kyunki|kaise|batao|bataiye|iska|uska|matlab|acha|accha|theek|doosra|tarika|udaa?haran|mujhe|aap|padhao|sikhao|sahi|galat|aur|mein|hai|hain|tha|thi|chahiye|please\s+hindi)\b/i;

/**
 * Detects language directly from explicit language requests or the student's latest message
 * while honoring ALL Sarvam-supported Indian languages.
 */
function detectTurnLanguage({ text = '', preferredLanguage = 'en', explicitLanguage = null }) {
  const s = String(text || '').trim();
  const requested = detectRequestedLanguage(s);
  if (requested) return requested;

  const explicitNorm = (explicitLanguage && !['auto', 'unknown'].includes(String(explicitLanguage).trim().toLowerCase()))
    ? normalizeLanguageCode(explicitLanguage, null)
    : null;
  const prefNorm = normalizeLanguageCode(preferredLanguage, 'en');
  const scriptLang = detectScriptLanguage(s, explicitNorm || prefNorm);
  if (scriptLang) return scriptLang;
  if (HINGLISH_MARKER_RE.test(s)) return 'hinglish';
  if (explicitNorm) return explicitNorm;
  if (s.length > 0 && /^[a-zA-Z0-9\s.,?!'"()\-+/*=^%<>:;]+$/.test(s)) {
    return (prefNorm !== 'en' && s.length < 18) ? prefNorm : 'en';
  }
  return prefNorm || 'en';
}

/**
 * Builds the complete student-specific grounded context before calling the AI Tutor LLM.
 * Separates educational data cleanly from prompt instructions.
 */
async function buildTutorTurnContext({
  studentUserId,
  conversation = null,
  documentId = null,
  subtopicId = null,
  blockId = null,
  conceptId = null,
  question = '',
  explicitLanguage = null
}) {
  const studentContext = await resolveStudentAcademicContext(studentUserId);
  const effectiveDocId = documentId || conversation?.contextBinding?.documentId || null;
  const effectiveSubtopicId = subtopicId || conversation?.contextBinding?.subtopicId || null;
  const effectiveBlockId = blockId || conversation?.contextBinding?.activeBlockId || null;
  const effectiveConceptId = conceptId || conversation?.contextBinding?.activeConceptIds?.[0] || null;

  const grounded = await retrieveGroundedLearningContext({
    studentContext,
    documentId: effectiveDocId ? String(effectiveDocId) : null,
    subtopicId: effectiveSubtopicId,
    blockId: effectiveBlockId,
    conceptId: effectiveConceptId,
    question
  });

  const cnvSummary = interpretCnvProfileForTutor(studentContext.cnvProfile);
  const priorMessages = Array.isArray(conversation?.messages) ? conversation.messages : [];
  const lastStrategiesUsed = conversation?.learningSignals?.lastStrategiesUsed || [];

  const matchedSubHits = (grounded.primaryConcepts || []).filter((c) => (c.tokenHits || 0) > 0);
  const subTitleWords = String(grounded.activeSubtopic?.title || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
  const qLower = String(question || '').toLowerCase();
  const touchesActiveTitle = subTitleWords.some((w) => qLower.includes(w));

  const scopeDecision = classifyAcademicScope({
    question,
    studentContext,
    matchedSubtopicConcepts: touchesActiveTitle && !matchedSubHits.length ? grounded.primaryConcepts : matchedSubHits,
    matchedCrossDocConcepts: grounded.relatedConcepts,
    isFollowUpInSession: priorMessages.length > 0
  });

  const strategyDecision = selectTeachingStrategy({
    messageText: question,
    cnvSummary,
    lastStrategiesUsed,
    hasFormulas: grounded.relevantFormulas.length > 0,
    hasVisuals: grounded.availableBlocks.some((b) => (b.format || b.blockType) === 'diagram_visual')
  });

  const targetLanguage = detectTurnLanguage({
    text: question,
    preferredLanguage: conversation?.lastDetectedLanguage || studentContext.preferredLanguage || 'en',
    explicitLanguage
  });

  const alternativeBlock = strategyDecision.studentRequestedAdaptation
    ? recommendAlternativeBlock({
        strategy: strategyDecision.strategy,
        cnvSummary,
        availableBlocks: grounded.availableBlocks,
        currentBlockId: grounded.activeBlock?.blockId || effectiveBlockId
      })
    : null;

  // Compact history turns isolated strictly to this student's current conversation
  const historyTurns = priorMessages.slice(-8).map((m) => ({
    role: m.role === 'student' ? 'user' : 'assistant',
    content: String(m.text || '').slice(0, 650),
    strategy: m.structuredResponse?.adaptationStrategy || null,
    conceptIds: m.conceptIds || []
  }));

  return {
    studentContext,
    cnvSummary,
    grounded,
    scopeDecision,
    strategyDecision,
    alternativeBlock,
    targetLanguage,
    historyTurns
  };
}

module.exports = {
  buildTutorTurnContext,
  detectTurnLanguage
};
