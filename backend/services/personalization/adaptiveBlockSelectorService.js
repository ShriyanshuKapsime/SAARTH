const crypto = require('crypto');
const config = require('../../config/env');
const LearningBlock = require('../../models/LearningBlock');
const CNVProfile = require('../../models/CNVProfile');
const MasterLearningTemplate = require('../../models/MasterLearningTemplate');
const PersonalizedLessonPlan = require('../../models/PersonalizedLessonPlan');
const LearningEffectivenessRecord = require('../../models/LearningEffectivenessRecord');
const { AiCallBudgetManager } = require('../ingestion/educationalMapperService');
const { adaptSubtopicForStudent } = require('./cnvContentAdapterService');

const DEFAULT_PASS_THRESHOLD_PCT = Math.min(90, Math.max(50, parseInt(process.env.SUBTOPIC_QUIZ_PASS_PCT || '60', 10)));

const CNV_PRIMARY_FORMAT_MAP = {
  visualSpatialProcessing: ['diagram_visual', 'comparison_table', 'concise_summary', 'detailed_explanation'],
  attentionRegulation: ['diagram_visual', 'concise_summary', 'story_narrative', 'detailed_explanation'],
  phonologicalProcessing: ['audio_lesson', 'story_narrative', 'concise_summary', 'detailed_explanation'],
  sensoryAndAccessSupport: ['audio_lesson', 'diagram_visual', 'concise_summary', 'detailed_explanation'],
  languageComprehension: ['story_narrative', 'concise_summary', 'diagram_visual', 'detailed_explanation'],
  fluidReasoningAndTransfer: ['story_narrative', 'worked_example', 'diagram_visual', 'detailed_explanation'],
  workingMemory: ['concise_summary', 'diagram_visual', 'story_narrative', 'detailed_explanation'],
  readingAndDecoding: ['concise_summary', 'audio_lesson', 'diagram_visual', 'detailed_explanation'],
  processingSpeedAndAutomaticity: ['concise_summary', 'diagram_visual', 'worked_example', 'detailed_explanation'],
  numericalProcessing: ['worked_example', 'formula_derivation', 'diagram_visual', 'detailed_explanation'],
  executiveFunction: ['guided_practice', 'concise_summary', 'worked_example', 'detailed_explanation'],
  writtenExpression: ['guided_practice', 'concise_summary', 'story_narrative', 'detailed_explanation']
};

/**
 * Determines ranked primary & fallback learning formats directly from validated CNV scores.
 */
function determinePrimaryFormatPreference(cnvProfile) {
  const validDims = (cnvProfile?.dimensions || [])
    .filter((d) => {
      const lsni = d.learningSupportNeedIndex ?? d.supportNeedIndex;
      const conf = Number(d.evidenceConfidence ?? d.confidence ?? 0.5);
      return d.evidenceStatus !== 'insufficient_evidence' && lsni != null && conf >= 0.28;
    })
    .map((d) => ({
      dimensionKey: d.dimensionKey,
      name: d.name,
      lsni: Number(d.learningSupportNeedIndex ?? d.supportNeedIndex),
      conf: Number(d.evidenceConfidence ?? d.confidence ?? 0.5)
    }))
    .sort((a, b) => (b.lsni * b.conf) - (a.lsni * a.conf));

  const highNeedDims = validDims.filter((d) => d.lsni >= 35);
  const dominant = highNeedDims[0] || null;
  const accReqs = new Set(cnvProfile?.accessibilityRequirements || []);

  if (!dominant) {
    return {
      validDims,
      dominantDims: [],
      preferredFormats: ['detailed_explanation', 'concise_summary', 'diagram_visual'],
      preferredModalityLabel: 'Balanced Conceptual Depth'
    };
  }

  let preferredFormats = CNV_PRIMARY_FORMAT_MAP[dominant.dimensionKey] || ['detailed_explanation', 'concise_summary'];
  if (accReqs.has('benefited_from_audio_narration') && !preferredFormats.includes('audio_lesson')) {
    preferredFormats = [preferredFormats[0], 'audio_lesson', ...preferredFormats.slice(1)];
  }

  return {
    validDims,
    dominantDims: highNeedDims.slice(0, 3),
    preferredFormats,
    preferredModalityLabel: `${dominant.name} Support (${Math.round(dominant.lsni)}/100)`
  };
}

/**
 * Computes BlockSuitability = sum_{valid k} ( (LSNI_k / 100) * BlockRelevance(block, k) * EvidenceConfidence_k )
 * Returns ranked score and full transparent trace without relying on missing/insufficient dimensions.
 */
function scoreBlockSuitability(block, cnvProfile, effectivenessHistory = {}) {
  const minConf = Number(block.personalization?.context?.evidenceRequirements?.minConfidence ?? 0.28);
  const requireSufficient = block.personalization?.context?.evidenceRequirements?.requireSufficientEvidence !== false;

  const validDims = (cnvProfile?.dimensions || []).filter((d) => {
    const lsni = d.learningSupportNeedIndex ?? d.supportNeedIndex;
    const conf = Number(d.evidenceConfidence ?? d.confidence ?? 0.5);
    if (lsni == null) return false;
    if (requireSufficient && d.evidenceStatus === 'insufficient_evidence') return false;
    if (conf < minConf) return false;
    return true;
  });
  const insufficientDims = (cnvProfile?.dimensions || [])
    .filter((d) => d.evidenceStatus === 'insufficient_evidence' || (d.learningSupportNeedIndex ?? d.supportNeedIndex) == null || Number(d.evidenceConfidence ?? d.confidence ?? 0.5) < minConf)
    .map((d) => d.dimensionKey);

  const covMap = block.cnvCoverageMap || {};
  const supportedList = new Map((block.supportedCnvs || []).map((sc) => [sc.dimensionKey, sc.relevance]));
  const contextSupportedSet = new Set(block.personalization?.context?.supportedCNVs || []);

  let cnvSuitabilitySum = 0;
  const contributors = [];

  for (const dim of validDims) {
    const rawLsni = dim.learningSupportNeedIndex ?? dim.supportNeedIndex;
    const lsniNorm = Math.max(0, Math.min(1, rawLsni / 100));
    let relevance = Number(covMap[dim.dimensionKey] ?? supportedList.get(dim.dimensionKey) ?? 0);
    if (contextSupportedSet.has(dim.dimensionKey) && relevance < 0.65) {
      relevance = 0.65;
    }
    const conf = Number(dim.evidenceConfidence ?? dim.confidence ?? 0.5);
    const contribution = lsniNorm * relevance * conf;
    cnvSuitabilitySum += contribution;
    if (lsniNorm >= 0.30 && relevance >= 0.55) {
      contributors.push({
        dimensionKey: dim.dimensionKey,
        name: dim.name,
        contribution: Number(contribution.toFixed(3))
      });
    }
  }

  contributors.sort((a, b) => b.contribution - a.contribution);

  // Adaptive effectiveness adjustments from prior student learning outcomes
  const fmt = block.format || 'detailed_explanation';
  let effectivenessBoost = 0;
  const preferredFormatsSet = new Set(effectivenessHistory.preferredAlternativeFormats || []);
  const effectiveFormats = new Set(effectivenessHistory.effectiveFormats || []);
  if (preferredFormatsSet.has(fmt)) effectivenessBoost += 0.35;
  if (effectiveFormats.has(fmt)) effectivenessBoost += 0.15;

  // Crisp CNV-profile primary format affinity so different CNV scores pick tailored representations
  const { preferredFormats } = determinePrimaryFormatPreference(cnvProfile);
  let primaryCnvBoost = 0;
  if (fmt === preferredFormats[0]) primaryCnvBoost = 0.85;
  else if (fmt === preferredFormats[1]) primaryCnvBoost = 0.45;
  else if (fmt === preferredFormats[2]) primaryCnvBoost = 0.20;

  // Baseline pedagogical coherence when profile is not yet assessed / insufficient
  const baselineAffinity = validDims.length === 0
    ? (fmt === 'detailed_explanation' ? 0.65 : (fmt === 'concise_summary' ? 0.45 : (fmt === 'worked_example' ? 0.40 : 0.25)))
    : 0;

  const suitabilityScore = Number((cnvSuitabilitySum + primaryCnvBoost + effectivenessBoost + baselineAffinity).toFixed(4));
  const reasons = contributors.slice(0, 2).map((c) => `Matched to ${c.name} (${Math.round(dimLsniLookup(validDims, c.dimensionKey))}/100)`);
  if (fmt === preferredFormats[0]) reasons.unshift(`Selected primary format (${fmt.replace(/_/g, ' ')}) for your CNV profile`);
  if (preferredFormatsSet.has(fmt)) reasons.push('Reinforced by prior lesson response');
  if (!reasons.length) reasons.push(`Core ${fmt.replace(/_/g, ' ')} curriculum representation`);

  return {
    suitabilityScore,
    contributors,
    insufficientDims,
    reasons
  };
}

function dimLsniLookup(validDims, key) {
  const f = validDims.find((d) => d.dimensionKey === key);
  return f ? (f.learningSupportNeedIndex ?? f.supportNeedIndex ?? 0) : 0;
}

/**
 * Generates or reuses a cached student-specific CNV coaching layer tailored to their
 * validated CNV vector + the chosen primary learning block.
 */
async function buildStudentCnvPersonalizationLayer({ cnvProfile, subtopic, primaryBlock, concepts = [], allowExternalApi = true }) {
  const { dominantDims, preferredModalityLabel } = determinePrimaryFormatPreference(cnvProfile);
  const topFocus = dominantDims.map((d) => `${d.name} (${Math.round(d.lsni)}/100)`);
  const conceptTitles = concepts.map((c) => c.title).filter(Boolean).slice(0, 4);
  const fmtLabel = String(primaryBlock?.format || 'detailed_explanation').replace(/_/g, ' ');

  const fallbackTakeaways = concepts.slice(0, 3).map((c) => `${c.title}: ${c.summary || c.definitions?.[0] || c.explanation || ''}`.trim()).filter(Boolean);
  const fallback = {
    topCnvFocus: topFocus,
    preferredModality: preferredModalityLabel,
    tutorSummary: topFocus.length > 0
      ? `Adapted for your profile (${topFocus.slice(0, 2).join(', ')}): using a ${fmtLabel} so you grasp ${subtopic.title} with less friction.`
      : `Balanced structured view selected for ${subtopic.title}; all core concepts preserved cleanly.`,
    personalizedGuidance: topFocus.length > 0
      ? `Focus step-by-step on ${conceptTitles.join(', ') || subtopic.title}. When ready, continue to the short quiz to verify understanding.`
      : `Review ${conceptTitles.join(', ') || subtopic.title} carefully, then complete the short quiz below.`,
    chunkedTakeaways: fallbackTakeaways,
    generatedBy: 'deterministic_cnv',
    generatedAt: new Date()
  };

  if (!allowExternalApi || config.nodeEnv === 'test' || !config.ai.isConfigured || topFocus.length === 0) {
    return fallback;
  }

  try {
    const budget = new AiCallBudgetManager(1);
    const prompt = `You are SAARTH's (System for Accessible, Adaptive, Responsive and Transformative Holistic Learning) adaptive educational tutor. Personalize HOW to teach the subtopic below to ONE specific student based on their validated CNV scores, WITHOUT omitting any academic concepts or formulas.

Student CNV Profile:
- Priority Support Needs: ${topFocus.join('; ')}
- Chosen Primary Format: ${fmtLabel}
- Subtopic: ${subtopic.title}
- Core Concepts: ${conceptTitles.join(', ')}
- Excerpt: ${String(primaryBlock?.explanation || subtopic.overview || '').slice(0, 600)}

Return strictly valid JSON:
{
  "tutorSummary": "1-2 warm, clear sentences explaining why this representation fits how this student learns best",
  "personalizedGuidance": "2-3 concise, actionable study cues tailored directly to their CNV scores (no diagnostic/clinical labels)",
  "chunkedTakeaways": ["Key idea 1 (<=20 words)", "Key idea 2 (<=20 words)", "Key idea 3 (<=20 words)"]
}`;
    const res = await budget.callJson('cnv_personalization', prompt, { maxTokens: 450, timeoutMs: 15000 });
    if (res.ok && res.data?.tutorSummary) {
      return {
        topCnvFocus: topFocus,
        preferredModality: preferredModalityLabel,
        tutorSummary: String(res.data.tutorSummary).trim().slice(0, 400),
        personalizedGuidance: String(res.data.personalizedGuidance || fallback.personalizedGuidance).trim().slice(0, 500),
        chunkedTakeaways: Array.isArray(res.data.chunkedTakeaways) && res.data.chunkedTakeaways.length
          ? res.data.chunkedTakeaways.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
          : fallbackTakeaways,
        generatedBy: 'groq_cnv_tutor',
        generatedAt: new Date()
      };
    }
  } catch (_) {
    // Graceful deterministic fallback on timeout/rate limit
  }
  return fallback;
}

/**
 * Selects ONE primary representation according to the student's CNV profile,
 * exposes all other approved teaching formats as optional alternatives ("Try another explanation"),
 * preserves resume state (activeBlockId & lessonStatus), and enriches with CNV tutoring guidance.
 */
async function selectAndAdaptSubtopicBlocks({
  studentId,
  document,
  subtopic,
  basePayload,
  cnvProfile,
  requestedBlockId = null,
  allowExternalApi = true
}) {
  const docId = document._id;
  const stId = subtopic.subtopicId;
  const allBlocks = basePayload.learningBlocks || [];

  // Only teacher-approved / published blocks are delivered to students
  const approvedBlocks = allBlocks.filter((b) => b.publicationState === 'published');
  if (approvedBlocks.length === 0) {
    return adaptSubtopicForStudent({
      ...basePayload,
      learningBlocks: [],
      awaitingTeacherApproval: allBlocks.length > 0,
      draftBlockCount: allBlocks.length,
      lessonPlan: null
    }, cnvProfile);
  }

  // Never use standalone independent_quiz as the main teaching representation when teaching blocks exist
  const nonQuizBlocks = approvedBlocks.filter((b) => b.format !== 'independent_quiz');
  const teachingCandidates = nonQuizBlocks.length > 0 ? nonQuizBlocks : approvedBlocks;

  const requiredConceptIds = [...new Set(
    (basePayload.concepts || []).map((c) => c.stableConceptId || c.id).filter(Boolean)
  )];

  const approvedSig = crypto
    .createHash('sha1')
    .update(teachingCandidates.map((b) => `${b.blockId}:${b.updatedAt || ''}:${b.format}`).join('|'))
    .digest('hex')
    .slice(0, 12);

  const [existingPlan, effRecord, pastEffRecords] = await Promise.all([
    PersonalizedLessonPlan.findOne({ studentId, documentId: docId, subtopicId: stId }),
    LearningEffectivenessRecord.findOne({ studentId, documentId: docId, subtopicId: stId }),
    LearningEffectivenessRecord.find({ studentId, effectivenessStatus: 'effective_retained' }).select('effectiveAdaptations').limit(10)
  ]);

  const effectiveFormats = new Set();
  for (const rec of pastEffRecords) {
    for (const fmt of (rec.effectiveAdaptations || [])) effectiveFormats.add(fmt);
  }
  const preferredAlternativeFormats = effRecord?.preferredAlternativeFormats || [];

  const cnvVer = cnvProfile?.profileVersion || 0;
  const effRevCount = effRecord?.preferredAlternativeFormats?.length || 0;
  const blockById = new Map(teachingCandidates.map((b) => [b.blockId, b]));

  let planDoc = null;

  if (
    existingPlan &&
    existingPlan.cnvProfileVersion === cnvVer &&
    existingPlan.approvedBlocksSignature === approvedSig &&
    existingPlan.adaptiveRevisionCount === effRevCount &&
    existingPlan.primaryBlockId &&
    blockById.has(existingPlan.primaryBlockId)
  ) {
    planDoc = existingPlan;
  } else {
    // Rank teaching representations strictly for THIS student's CNV vector -> pick 1 Primary Block
    const ranked = teachingCandidates.map((b) => {
      const scoreInfo = scoreBlockSuitability(b, cnvProfile, {
        preferredAlternativeFormats,
        effectiveFormats: [...effectiveFormats]
      });
      return { block: b, ...scoreInfo };
    }).sort((a, b) => b.suitabilityScore - a.suitabilityScore);

    const primaryEntry = ranked[0];
    const primaryBlock = primaryEntry.block;
    const coveredSet = new Set(primaryBlock.linkedConceptIds || []);
    const conceptCoverageVerified = requiredConceptIds.length === 0 || requiredConceptIds.every((cid) => coveredSet.has(cid));
    const insufficientDimensionsExcluded = primaryEntry.insufficientDims || [];

    const cnvPersonalization = (existingPlan?.cnvPersonalization?.tutorSummary && existingPlan.cnvProfileVersion === cnvVer)
      ? existingPlan.cnvPersonalization
      : await buildStudentCnvPersonalizationLayer({
          cnvProfile,
          subtopic,
          primaryBlock,
          concepts: basePayload.concepts || [],
          allowExternalApi
        });

    const preserveActive = existingPlan?.activeBlockId && blockById.has(existingPlan.activeBlockId)
      ? existingPlan.activeBlockId
      : primaryBlock.blockId;

    planDoc = await PersonalizedLessonPlan.findOneAndUpdate(
      { studentId, documentId: docId, subtopicId: stId },
      {
        $set: {
          cnvProfileVersion: cnvVer,
          approvedBlocksSignature: approvedSig,
          primaryBlockId: primaryBlock.blockId,
          primaryFormat: primaryBlock.format || 'detailed_explanation',
          activeBlockId: preserveActive,
          selectedBlockIds: [primaryBlock.blockId],
          orderedBlocks: [{
            blockId: primaryBlock.blockId,
            format: primaryBlock.format || 'detailed_explanation',
            title: primaryBlock.title,
            suitabilityScore: primaryEntry.suitabilityScore,
            coveredConceptIds: primaryBlock.linkedConceptIds || [],
            reasons: primaryEntry.reasons
          }],
          requiredConceptIds,
          coveredConceptIds: [...coveredSet],
          conceptCoverageVerified,
          insufficientDimensionsExcluded,
          activeAdaptations: primaryEntry.reasons,
          adaptiveRevisionCount: effRevCount,
          cnvPersonalization
        },
        $addToSet: { viewedBlockIds: preserveActive }
      },
      { upsert: true, new: true }
    );
  }

  // Handle optional "Try another explanation" switch or persistent resume block
  let activeBlock = blockById.get(requestedBlockId || '') || blockById.get(planDoc.activeBlockId) || blockById.get(planDoc.primaryBlockId) || teachingCandidates[0];
  if (requestedBlockId && blockById.has(requestedBlockId) && planDoc.activeBlockId !== requestedBlockId) {
    planDoc.activeBlockId = requestedBlockId;
    if (!(planDoc.viewedBlockIds || []).includes(requestedBlockId)) {
      planDoc.viewedBlockIds = [...(planDoc.viewedBlockIds || []), requestedBlockId];
    }
    await planDoc.save();
  }

  const alternativeBlocksAvailable = teachingCandidates
    .filter((b) => b.blockId !== activeBlock.blockId)
    .map((b) => ({
      blockId: b.blockId,
      title: b.title,
      format: b.format,
      isPrimaryRecommendation: b.blockId === planDoc.primaryBlockId
    }));

  const template = await MasterLearningTemplate.findOne({ documentId: docId }).select('chapters subtopics');
  const chapterProgress = await computeChapterProgress(studentId, docId, template);

  return adaptSubtopicForStudent({
    ...basePayload,
    learningBlocks: [activeBlock],
    primaryBlockMeta: {
      blockId: planDoc.primaryBlockId,
      format: planDoc.primaryFormat,
      isViewingPrimary: activeBlock.blockId === planDoc.primaryBlockId
    },
    activeBlockId: activeBlock.blockId,
    lessonStatus: planDoc.lessonStatus || 'in_progress',
    quizState: planDoc.quizState || { passingThreshold: DEFAULT_PASS_THRESHOLD_PCT, passed: false, bestScorePct: 0, attemptsCount: 0 },
    cnvPersonalization: planDoc.cnvPersonalization || null,
    alternativeBlocksAvailable,
    lessonPlan: planDoc,
    chapterProgress,
    learningEffectiveness: effRecord || null,
    awaitingTeacherApproval: false
  }, cnvProfile);
}

/**
 * Records block-level pre/post mastery, hints, reattempts, delayed recall, transfer,
 * and help requests. Never mutates underlying CNVProfile from single-lesson difficulty;
 * adapts lesson delivery if understanding stays weak.
 */
async function recordBlockEffectivenessAndAdapt({ studentId, documentId, subtopicId, payload = {} }) {
  const {
    blockId,
    completed = true,
    preScore01 = null,
    postScore01 = null,
    hintsUsed = 0,
    reattemptCount = 0,
    durationMs = null,
    modalityUsed = 'visual_text',
    accessibilityUsed = [],
    helpRequested = false,
    delayedRecallScore01 = null,
    transferScore01 = null,
    preferredAlternativeFormat = null
  } = payload;

  const [block, plan, existingEff] = await Promise.all([
    LearningBlock.findOne({ documentId, blockId }),
    PersonalizedLessonPlan.findOne({ studentId, documentId, subtopicId }),
    LearningEffectivenessRecord.findOne({ studentId, documentId, subtopicId })
  ]);

  const outcomes = existingEff ? [...existingEff.blockOutcomes] : [];
  const fmt = block?.format || 'detailed_explanation';
  const prevIdx = outcomes.findIndex((o) => o.blockId === blockId);

  const cleanPre = preScore01 != null ? Number(preScore01) : (prevIdx >= 0 ? outcomes[prevIdx].preScore01 : null);
  const cleanPost = postScore01 != null ? Number(postScore01) : (prevIdx >= 0 ? outcomes[prevIdx].postScore01 : null);
  const masteryDelta = (cleanPre != null && cleanPost != null) ? Number((cleanPost - cleanPre).toFixed(3)) : null;

  const entry = {
    blockId,
    format: fmt,
    completed: Boolean(completed),
    preScore01: cleanPre,
    postScore01: cleanPost,
    hintsUsed: Number(hintsUsed) || 0,
    reattemptCount: Number(reattemptCount) || 0,
    durationMs: durationMs != null ? Number(durationMs) : null,
    modalityUsed,
    accessibilityUsed: Array.isArray(accessibilityUsed) ? accessibilityUsed : [],
    helpRequested: Boolean(helpRequested),
    masteryDelta,
    updatedAt: new Date()
  };

  if (prevIdx >= 0) outcomes[prevIdx] = entry;
  else outcomes.push(entry);

  const preVals = outcomes.map((o) => o.preScore01).filter((v) => v != null);
  const postVals = outcomes.map((o) => o.postScore01).filter((v) => v != null);
  const preMean = preVals.length ? Number((preVals.reduce((a, b) => a + b, 0) / preVals.length).toFixed(3)) : null;
  const postMean = postVals.length ? Number((postVals.reduce((a, b) => a + b, 0) / postVals.length).toFixed(3)) : null;
  const overallDelta = (preMean != null && postMean != null) ? Number((postMean - preMean).toFixed(3)) : null;

  const effectiveAdaptations = new Set(existingEff?.effectiveAdaptations || []);
  const remainingDifficulties = new Set();
  const preferredAltSet = new Set(existingEff?.preferredAlternativeFormats || []);

  if (masteryDelta != null && masteryDelta > 0) effectiveAdaptations.add(fmt);
  if (cleanPost != null && cleanPost >= 0.75) effectiveAdaptations.add(fmt);

  const weakPost = cleanPost != null && cleanPost < 0.6;
  if (helpRequested || weakPost) {
    if (block?.linkedConceptNames?.length) {
      remainingDifficulties.add(`Concept reinforcement helpful for ${block.linkedConceptNames[0]}`);
    }
    const candidateAlts = ['diagram_visual', 'story_narrative', 'worked_example', 'audio_lesson', 'guided_practice'];
    const altBlocks = await LearningBlock.find({
      documentId,
      subtopicId,
      publicationState: 'published',
      blockId: { $nin: plan?.selectedBlockIds || [blockId] }
    }).select('blockId format title');

    let pickedAlt = null;
    if (preferredAlternativeFormat) {
      pickedAlt = altBlocks.find((a) => a.format === preferredAlternativeFormat);
    }
    if (!pickedAlt) {
      for (const cf of candidateAlts) {
        if (cf !== fmt) {
          pickedAlt = altBlocks.find((a) => a.format === cf);
          if (pickedAlt) break;
        }
      }
    }
    if (pickedAlt) preferredAltSet.add(pickedAlt.format);
  }

  let effectivenessStatus = 'insufficient_data';
  if (postVals.length >= 1 && (overallDelta == null || overallDelta >= 0) && postMean >= 0.65 && !helpRequested) {
    effectivenessStatus = 'effective_retained';
  } else if (helpRequested || (postMean != null && postMean < 0.6)) {
    effectivenessStatus = 'needs_alternative_representation';
  }

  const evidenceConfidence = Number(Math.min(1, outcomes.length * 0.25 + (postVals.length > 0 ? 0.3 : 0) + (preVals.length > 0 ? 0.2 : 0)).toFixed(3));

  const record = await LearningEffectivenessRecord.findOneAndUpdate(
    { studentId, documentId, subtopicId },
    {
      $set: {
        conceptsTaught: plan?.coveredConceptIds || block?.linkedConceptIds || [],
        selectedBlockIds: plan?.selectedBlockIds || [blockId],
        adaptationsApplied: plan?.activeAdaptations || [],
        blockOutcomes: outcomes,
        preLearningScore01: preMean,
        postLearningScore01: postMean,
        improvementDelta: overallDelta,
        ...(delayedRecallScore01 != null ? { delayedRecallScore01: Number(delayedRecallScore01) } : {}),
        ...(transferScore01 != null ? { transferScore01: Number(transferScore01) } : {}),
        remainingDifficulties: [...remainingDifficulties],
        effectiveAdaptations: [...effectiveAdaptations],
        preferredAlternativeFormats: [...preferredAltSet],
        effectivenessStatus,
        evidenceConfidence
      }
    },
    { upsert: true, new: true }
  );

  let alternativeOffered = null;
  if (effectivenessStatus === 'needs_alternative_representation') {
    const unusedApproved = await LearningBlock.findOne({
      documentId,
      subtopicId,
      publicationState: 'published',
      blockId: { $nin: plan?.selectedBlockIds || [blockId] },
      ...(preferredAltSet.size ? { format: { $in: [...preferredAltSet] } } : {})
    });
    if (unusedApproved) {
      alternativeOffered = unusedApproved;
      if (plan && !plan.selectedBlockIds.includes(unusedApproved.blockId)) {
        plan.selectedBlockIds.push(unusedApproved.blockId);
        plan.orderedBlocks.push({
          blockId: unusedApproved.blockId,
          format: unusedApproved.format,
          title: unusedApproved.title,
          suitabilityScore: 0.9,
          coveredConceptIds: unusedApproved.linkedConceptIds || [],
          reasons: ['Added as adaptive alternative after help/effectiveness check']
        });
        plan.adaptiveRevisionCount += 1;
        await plan.save();
      }
    }
  }

  return {
    effectivenessRecord: record,
    nextAction: alternativeOffered ? 'offer_alternative_block' : 'continue',
    alternativeBlock: alternativeOffered
  };
}

/**
 * Computes chapter-level student progress strictly from passed subtopic quizzes.
 * 100% ONLY when ALL subtopics in the chapter have quizState.passed === true.
 */
async function computeChapterProgress(studentId, documentId, template) {
  const subtopics = template?.subtopics?.length > 0
    ? template.subtopics
    : (template?.chapters?.[0]?.sections || []).map((s, i) => ({ subtopicId: s.id || `legacy_sub_${i}`, title: s.title }));

  const plans = await PersonalizedLessonPlan.find({ studentId, documentId }).lean();
  const planMap = new Map(plans.map((p) => [p.subtopicId, p]));

  let completedSubtopics = 0;
  let scoreSum = 0;
  let scoredCount = 0;
  let resumeSubtopicId = null;

  const subtopicProgress = subtopics.map((st, idx) => {
    const p = planMap.get(st.subtopicId);
    const passed = Boolean(p?.quizState?.passed);
    if (passed) completedSubtopics += 1;
    else if (!resumeSubtopicId) resumeSubtopicId = st.subtopicId;

    if (p?.quizState?.bestScorePct > 0 || passed) {
      scoreSum += Number(p.quizState.bestScorePct || 0);
      scoredCount += 1;
    }
    return {
      order: idx + 1,
      subtopicId: st.subtopicId,
      title: st.title,
      sectionCode: st.sectionCode || '',
      lessonStatus: passed ? 'completed' : (p?.lessonStatus || 'not_started'),
      passed,
      bestScorePct: p?.quizState?.bestScorePct ?? null,
      attemptsCount: p?.quizState?.attemptsCount || 0,
      primaryFormat: p?.primaryFormat || null
    };
  });

  const totalSubtopics = subtopics.length;
  const progressPct = totalSubtopics > 0 ? Math.round((completedSubtopics / totalSubtopics) * 100) : 0;
  const isChapterCompleted = totalSubtopics > 0 && completedSubtopics === totalSubtopics;
  const averageBestScorePct = scoredCount > 0 ? Math.round(scoreSum / scoredCount) : 0;

  return {
    totalSubtopics,
    completedSubtopics,
    progressPct,
    isChapterCompleted,
    averageBestScorePct,
    resumeSubtopicId: resumeSubtopicId || subtopics[0]?.subtopicId || null,
    subtopicProgress
  };
}

/**
 * Builds deterministic canonical subtopic quiz items (strictly grounded in template & blocks).
 */
function buildSubtopicQuizItems(template, subtopic, subBlocks = [], concepts = []) {
  const stId = subtopic.subtopicId;
  const pStart = subtopic.pageStart || 1;
  const pEnd = subtopic.pageEnd || pStart;
  const seenPrompts = new Set();
  const items = [];

  const pushItem = ({ questionText, options = [], correctOption = '', explanation = '', hint = '' }) => {
    const qt = String(questionText || '').trim();
    const ans = String(correctOption || '').trim();
    if (!qt || !ans || seenPrompts.has(qt.toLowerCase())) return;
    seenPrompts.add(qt.toLowerCase());

    let cleanOpts = Array.isArray(options) ? options.map((o) => String(o || '').trim()).filter(Boolean) : [];
    if (cleanOpts.length < 2) {
      cleanOpts = [
        ans,
        `Partial statement unrelated to ${subtopic.title}`,
        `Opposite principle contradicted by ${concepts[0]?.title || subtopic.title}`
      ];
    } else if (!cleanOpts.some((o) => o.toLowerCase() === ans.toLowerCase())) {
      cleanOpts = [ans, ...cleanOpts.slice(0, 3)];
    }

    // Deterministic rotation based on question text length so answer isn't always option A
    const rot = qt.length % cleanOpts.length;
    const rotated = [...cleanOpts.slice(rot), ...cleanOpts.slice(0, rot)];

    items.push({
      questionIndex: items.length,
      questionText: qt,
      questionType: 'mcq',
      options: rotated,
      correctOption: ans,
      hint: hint || `Re-check the core idea of ${concepts[0]?.title || subtopic.title}.`,
      explanation: explanation || `Verified from ${subtopic.title}: ${ans}`
    });
  };

  // 1. Published quiz / guided practice block structured items
  for (const blk of subBlocks) {
    for (const qi of (blk.quizItems || [])) {
      pushItem({
        questionText: qi.questionText,
        options: qi.options,
        correctOption: qi.correctOption,
        hint: qi.hint,
        explanation: qi.explanation
      });
    }
  }

  // 2. Template assessments for this subtopic / overlapping page range
  const subAssess = (template?.assessments || []).filter(
    (q) => q.subtopicId === stId || (q.pageNumber >= pStart && q.pageNumber <= pEnd)
  );
  for (const q of subAssess) {
    if (q.answerOrSolution) {
      pushItem({
        questionText: q.questionText,
        options: q.options || [],
        correctOption: q.answerOrSolution,
        explanation: q.answerOrSolution
      });
    }
  }

  // 3. Concept & formula recall checks if subtopic needs >= 3 structured quiz questions
  for (const c of concepts) {
    if (items.length >= 4) break;
    const def = c.definitions?.[0] || c.summary || c.explanation || '';
    if (def && c.title) {
      pushItem({
        questionText: `Which statement best describes "${c.title}" in ${subtopic.title}?`,
        options: [
          def,
          `${c.title} refers to a property observed only outside matter and atoms`,
          `${c.title} rejects conservation of mass and experimental evidence`
        ],
        correctOption: def,
        explanation: `${c.title}: ${def}`
      });
    }
  }

  return items.slice(0, 5);
}

/**
 * Evaluates mandatory subtopic quiz strictly server-side.
 * Passing marks subtopic complete and updates chapter progress;
 * Failing preserves incomplete state and prescribes a different remediation block.
 */
async function submitSubtopicQuiz({ studentId, document, template, subtopic, subBlocks = [], concepts = [], answers = [], cnvProfile }) {
  const docId = document._id;
  const stId = subtopic.subtopicId;
  const quizItems = buildSubtopicQuizItems(template, subtopic, subBlocks, concepts);
  const totalCount = quizItems.length;

  let correctCount = 0;
  const evaluated = quizItems.map((qi, idx) => {
    const submittedObj = Array.isArray(answers)
      ? (answers.find((a) => Number(a?.questionIndex) === idx) ?? answers[idx])
      : null;
    const submittedRaw = typeof submittedObj === 'string'
      ? submittedObj
      : String(submittedObj?.answer ?? submittedObj?.selectedOption ?? '').trim();

    const normSub = submittedRaw.toLowerCase();
    const normExp = qi.correctOption.toLowerCase();
    const isCorrect = Boolean(normSub) && (
      normSub === normExp ||
      (normSub.length >= 6 && (normExp.includes(normSub) || normSub.includes(normExp)))
    );
    if (isCorrect) correctCount += 1;

    return {
      questionIndex: idx,
      questionText: qi.questionText,
      submittedAnswer: submittedRaw,
      expectedAnswer: qi.correctOption,
      isCorrect,
      feedback: isCorrect ? `Correct: ${qi.explanation}` : `Review needed — Expected: ${qi.explanation}`
    };
  });

  const scorePct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 100;
  let plan = await PersonalizedLessonPlan.findOne({ studentId, documentId: docId, subtopicId: stId });
  if (!plan) {
    plan = new PersonalizedLessonPlan({
      studentId,
      documentId: docId,
      subtopicId: stId,
      primaryBlockId: subBlocks[0]?.blockId || null,
      activeBlockId: subBlocks[0]?.blockId || null,
      selectedBlockIds: subBlocks[0]?.blockId ? [subBlocks[0].blockId] : []
    });
  }

  const threshold = plan.quizState?.passingThreshold || DEFAULT_PASS_THRESHOLD_PCT;
  const passed = scorePct >= threshold;
  const attemptsCount = (plan.quizState?.attemptsCount || 0) + 1;
  const prevBest = plan.quizState?.bestScorePct || 0;

  let remediationBlock = null;
  if (!passed) {
    const publishedTeaching = subBlocks.filter((b) => b.publicationState === 'published' && b.format !== 'independent_quiz');
    const remediationPriority = ['diagram_visual', 'worked_example', 'story_narrative', 'concise_summary', 'guided_practice', 'detailed_explanation'];
    const unused = publishedTeaching.filter((b) => b.blockId !== plan.activeBlockId);
    for (const fmt of remediationPriority) {
      const match = unused.find((b) => b.format === fmt);
      if (match) { remediationBlock = match; break; }
    }
    if (!remediationBlock && unused.length > 0) remediationBlock = unused[0];
    if (remediationBlock) {
      plan.activeBlockId = remediationBlock.blockId;
      if (!(plan.viewedBlockIds || []).includes(remediationBlock.blockId)) {
        plan.viewedBlockIds = [...(plan.viewedBlockIds || []), remediationBlock.blockId];
      }
    }
    plan.lessonStatus = 'remediation_needed';
  } else {
    plan.lessonStatus = 'completed';
    if (!plan.quizState?.completedAt) {
      plan.quizState = plan.quizState || {};
      plan.quizState.completedAt = new Date();
    }
  }

  const attemptEntry = {
    attemptNumber: attemptsCount,
    submittedAt: new Date(),
    scorePct,
    correctCount,
    totalCount,
    passed,
    recommendedRemediationBlockId: remediationBlock?.blockId || null,
    answers: evaluated
  };

  plan.quizState = {
    passingThreshold: threshold,
    passed: Boolean(plan.quizState?.passed || passed),
    bestScorePct: Math.max(prevBest, scorePct),
    lastAttemptScorePct: scorePct,
    attemptsCount,
    completedAt: (plan.quizState?.completedAt) || (passed ? new Date() : null),
    attempts: [...(plan.quizState?.attempts || []), attemptEntry]
  };
  await plan.save();

  // Keep LearningEffectivenessRecord synchronized cleanly
  await recordBlockEffectivenessAndAdapt({
    studentId,
    documentId: docId,
    subtopicId: stId,
    payload: {
      blockId: plan.activeBlockId || subBlocks[0]?.blockId || 'quiz_check',
      completed: passed,
      postScore01: Number((scorePct / 100).toFixed(2)),
      reattemptCount: Math.max(0, attemptsCount - 1),
      helpRequested: !passed
    }
  }).catch(() => {});

  const chapterProgress = await computeChapterProgress(studentId, docId, template);
  const subList = template?.subtopics || [];
  const currIdx = subList.findIndex((s) => s.subtopicId === stId);
  const nextSubtopic = (currIdx >= 0 && currIdx + 1 < subList.length) ? {
    subtopicId: subList[currIdx + 1].subtopicId,
    title: subList[currIdx + 1].title,
    sectionCode: subList[currIdx + 1].sectionCode || ''
  } : null;

  return {
    passed,
    scorePct,
    passingThreshold: threshold,
    correctCount,
    totalCount,
    attemptNumber: attemptsCount,
    feedback: evaluated,
    remediationBlock: remediationBlock
      ? { blockId: remediationBlock.blockId, title: remediationBlock.title, format: remediationBlock.format }
      : null,
    nextSubtopic,
    chapterProgress
  };
}

/**
 * Answers student concept questions grounded strictly in canonical subtopic content
 * and adapted to their validated CNV profile (Groq online + deterministic offline fallback).
 */
async function askCnvAiTutor({ cnvProfile, subtopic, concepts = [], formulas = [], question = '', allowExternalApi = true }) {
  const { dominantDims } = determinePrimaryFormatPreference(cnvProfile);
  const topFocus = dominantDims.map((d) => `${d.name} (${Math.round(d.lsni)}/100)`).slice(0, 2);
  const qClean = String(question || '').trim().slice(0, 500);
  if (!qClean) {
    return { answer: 'Ask any question about this subtopic and I will walk you through it step by step.', source: 'deterministic_cnv_tutor' };
  }

  const relevantConcept = concepts.find((c) => qClean.toLowerCase().includes(String(c.title || '').toLowerCase())) || concepts[0];
  const fallbackSteps = [
    relevantConcept ? `Core Idea (${relevantConcept.title}): ${relevantConcept.summary || relevantConcept.definitions?.[0] || relevantConcept.explanation}` : subtopic.overview,
    formulas[0] ? `Formula Link: ${formulas[0].title} -> ${formulas[0].expression}` : null,
    `Tip for how you learn${topFocus.length ? ` (${topFocus.join(', ')})` : ''}: connect this definition back to a concrete example before moving to the quiz.`
  ].filter(Boolean);

  if (allowExternalApi && config.nodeEnv !== 'test' && config.ai.isConfigured) {
    try {
      const budget = new AiCallBudgetManager(1);
      const prompt = `You are SAARTH's adaptive AI tutor. Answer the student's question accurately using ONLY the canonical textbook concepts provided below, formatted clearly for their CNV learning profile (${topFocus.join(', ') || 'Balanced learner'}).
Subtopic: ${subtopic.title}
Concepts: ${concepts.map((c) => `${c.title}: ${c.summary || c.explanation || ''}`).join(' | ').slice(0, 1200)}
Formulas: ${formulas.map((f) => `${f.title}: ${f.expression}`).join(' | ').slice(0, 400)}
Student Question: ${qClean}

Return strictly valid JSON: { "answer": "Clear 2-4 sentence explanation tailored to student", "keySteps": ["Step 1", "Step 2"] }`;
      const res = await budget.callJson('student_cnv_tutor', prompt, { maxTokens: 500, timeoutMs: 15000 });
      if (res.ok && res.data?.answer) {
        return {
          answer: String(res.data.answer).trim(),
          keySteps: Array.isArray(res.data.keySteps) ? res.data.keySteps.map(String) : fallbackSteps,
          cnvFocusUsed: topFocus,
          source: 'groq_cnv_tutor'
        };
      }
    } catch (_) {
      // Fall back safely
    }
  }

  return {
    answer: fallbackSteps.join(' '),
    keySteps: fallbackSteps,
    cnvFocusUsed: topFocus,
    source: 'deterministic_cnv_tutor'
  };
}

module.exports = {
  DEFAULT_PASS_THRESHOLD_PCT,
  determinePrimaryFormatPreference,
  scoreBlockSuitability,
  buildStudentCnvPersonalizationLayer,
  selectAndAdaptSubtopicBlocks,
  recordBlockEffectivenessAndAdapt,
  computeChapterProgress,
  buildSubtopicQuizItems,
  submitSubtopicQuiz,
  askCnvAiTutor
};
