const CNVProfile = require('../../models/CNVProfile');

function toDimMap(cnvProfile) {
  const map = new Map();
  for (const d of (cnvProfile?.dimensions || [])) {
    map.set(d.dimensionKey, d);
  }
  return map;
}

function splitSentencesReadable(text) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function addSyllableCue(term) {
  const clean = String(term || '').trim();
  if (clean.length < 7 || clean.includes(' ')) return clean;
  // Simple readable vowel-consonant boundary break hint without corrupting canonical spelling
  return clean.replace(/([bcdfghjklmnpqrstvwxyz][aeiouy])([bcdfghjklmnpqrstvwxyz][aeiouy])/gi, '$1·$2');
}

function needsSupportFor(dimMap, key, threshold = 35, minConf = 0.28) {
  const d = dimMap.get(key);
  if (!d) return false;
  if (d.evidenceStatus === 'insufficient_evidence') return false;
  const conf = Number(d.evidenceConfidence ?? d.confidence ?? 0.5);
  if (conf < minConf) return false;
  const lsni = d.learningSupportNeedIndex ?? d.supportNeedIndex;
  if (lsni !== null && lsni !== undefined && lsni >= threshold) return true;
  if (d.performanceIndex !== null && d.performanceIndex !== undefined && d.performanceIndex < 70) return true;
  return false;
}

const DEFAULT_FALLBACK_SCOPE = [
  'presentation_format',
  'explanation_scaffolding',
  'sentence_segmentation',
  'concept_segmentation',
  'audio_support',
  'audio_pronunciation',
  'visual_support',
  'worked_example_depth',
  'practice_hints',
  'pacing',
  'accessibility'
];

/**
 * Pure presentation & scaffolding layer over canonical MasterLearningTemplate + LearningBlocks.
 * Enforces block.personalization.scope and block.personalization.context strictly.
 * NEVER mutates or omits canonical curriculum concepts, terminology, formulas, or academic rigor.
 */
function adaptSubtopicForStudent(subtopicPayload, cnvProfile) {
  const dimMap = toDimMap(cnvProfile);
  const completed = cnvProfile?.assessmentCompletionStatus === 'completed';
  const accReqs = new Set(cnvProfile?.accessibilityRequirements || []);

  const flags = {
    syllableCues: needsSupportFor(dimMap, 'phonologicalProcessing'),
    plainLanguageBridge: needsSupportFor(dimMap, 'languageComprehension'),
    chunkedReading: needsSupportFor(dimMap, 'readingAndDecoding') || accReqs.has('benefits_from_chunked_reading_pacing'),
    writingScaffolds: needsSupportFor(dimMap, 'writtenExpression'),
    expandedFormulaSteps: needsSupportFor(dimMap, 'numericalProcessing'),
    pinnedMemoryAnchor: needsSupportFor(dimMap, 'workingMemory'),
    focusedTaskBounds: needsSupportFor(dimMap, 'attentionRegulation'),
    explicitSequenceChecklist: needsSupportFor(dimMap, 'executiveFunction'),
    selfPacedDelivery: true, // Always self-paced, reinforced when dim 9 indicates support
    concreteBridgeFirst: needsSupportFor(dimMap, 'fluidReasoningAndTransfer'),
    visualFocusFirst: needsSupportFor(dimMap, 'visualSpatialProcessing'),
    comfortableText: needsSupportFor(dimMap, 'sensoryAndAccessSupport') || accReqs.has('preferred_larger_text_during_tasks'),
    highContrast: accReqs.has('preferred_high_contrast_during_tasks'),
    audioPreferred: accReqs.has('benefited_from_audio_narration') || cnvProfile?.languageContext?.preferredMode === 'audio'
  };

  const activeDimensions = [];
  if (completed) {
    for (const d of (cnvProfile.dimensions || [])) {
      if (needsSupportFor(dimMap, d.dimensionKey)) {
        activeDimensions.push({
          dimensionId: d.dimensionId,
          dimensionKey: d.dimensionKey,
          name: d.name,
          supportNeedIndex: d.learningSupportNeedIndex ?? d.supportNeedIndex,
          adaptationApplied: d.supportRecommendations?.[0] || d.educationalInterpretation || 'Guided scaffolding enabled.'
        });
      }
    }
  }

  const rawBlocks = subtopicPayload.learningBlocks || [];
  const totalBlocks = rawBlocks.length;

  const adaptedLearningBlocks = rawBlocks.map((blockDoc, idx) => {
    const b = blockDoc.toObject ? blockDoc.toObject() : { ...blockDoc };
    const scopeArr = Array.isArray(b.personalization?.scope) && b.personalization.scope.length > 0
      ? b.personalization.scope
      : DEFAULT_FALLBACK_SCOPE;
    const allowedScope = new Set(scopeArr);
    const blockMinConf = Number(b.personalization?.context?.evidenceRequirements?.minConfidence ?? 0.28);

    // Block-level sufficiency-checked flags gated by personalization.scope
    const allow = (k) => allowedScope.has(k);
    const useChunked = (allow('sentence_segmentation') || allow('concept_segmentation'))
      && (needsSupportFor(dimMap, 'readingAndDecoding', 35, blockMinConf) || accReqs.has('benefits_from_chunked_reading_pacing'));
    const usePlainBridge = allow('explanation_scaffolding') && needsSupportFor(dimMap, 'languageComprehension', 35, blockMinConf);
    const usePronunciation = (allow('audio_pronunciation') || allow('audio_support')) && needsSupportFor(dimMap, 'phonologicalProcessing', 35, blockMinConf);
    const useVisualFocus = allow('visual_support') && needsSupportFor(dimMap, 'visualSpatialProcessing', 35, blockMinConf)
      && ((b.visualAssets?.length || 0) > 0 || (b.visualReferences?.length || 0) > 0);
    const useFormulaDepth = allow('worked_example_depth') && needsSupportFor(dimMap, 'numericalProcessing', 35, blockMinConf);
    const useHints = allow('practice_hints') && (needsSupportFor(dimMap, 'executiveFunction', 35, blockMinConf) || needsSupportFor(dimMap, 'writtenExpression', 35, blockMinConf));
    const useSlowerAudio = (allow('audio_support') || allow('pacing')) && (flags.audioPreferred || needsSupportFor(dimMap, 'phonologicalProcessing', 35, blockMinConf));

    const sentences = splitSentencesReadable(b.explanation);
    const appliedAdaptations = [];
    if (useChunked && sentences.length > 1) appliedAdaptations.push('sentence_segmentation');
    if (usePlainBridge) appliedAdaptations.push('explanation_scaffolding');
    if (usePronunciation && (b.keyTerminology?.length || 0) > 0) appliedAdaptations.push('audio_pronunciation');
    if (useVisualFocus) appliedAdaptations.push('visual_support');
    if (useFormulaDepth && ((b.structuredFormulas?.length || 0) > 0 || (b.workedExampleStruct?.length || 0) > 0)) appliedAdaptations.push('worked_example_depth');
    if (useHints) appliedAdaptations.push('practice_hints');
    if (useSlowerAudio) appliedAdaptations.push('audio_support');
    if (allow('accessibility') && (flags.comfortableText || flags.highContrast)) appliedAdaptations.push('accessibility');

    const adaptedPresentation = {
      taskBoundary: `Step ${idx + 1} of ${totalBlocks} · Self-paced, untimed study block`,
      readingChunks: useChunked && sentences.length > 1 ? sentences : null,
      plainLanguageBridge: usePlainBridge && b.learningObjective
        ? `In simple words: This step helps you ${b.learningObjective.charAt(0).toLowerCase() + b.learningObjective.slice(1)}`
        : null,
      pronunciationCues: usePronunciation
        ? (b.keyTerminology || []).map((t) => ({
            term: t.term,
            pronunciationHint: addSyllableCue(t.term),
            definition: t.definition
          }))
        : [],
      pinnedMemoryCard: allow('concept_segmentation') || allow('explanation_scaffolding')
        ? {
            objective: b.learningObjective || '',
            keyTerms: (b.keyTerminology || []).slice(0, 4).map((t) => `${t.term}: ${t.definition}`),
            formulas: (b.formulasAndDerivations || []).map((f) => `${f.title}: ${f.expression}`)
          }
        : null,
      sequenceChecklist: allow('pacing') || allow('concept_segmentation')
        ? [
            '1. Read the Goal & Big Idea',
            ...((b.visualAssets?.length || b.visualReferences?.length) ? ['2. Inspect the Diagram / Table'] : []),
            ...((b.workedExampleStruct?.length || b.workedExamples?.length) ? ['3. Walk Through the Example'] : []),
            ...((b.quizItems?.length || b.practiceQuestions?.length) ? ['4. Try the Practice Check'] : [])
          ]
        : [],
      expandedFormulaNotes: useFormulaDepth
        ? (b.structuredFormulas?.length ? b.structuredFormulas : (b.formulasAndDerivations || [])).map((f) => ({
            title: f.title,
            expression: f.expression,
            variableGuide: (f.variables || []).map((v) => `${v.symbol} = ${v.meaning}`).join(' · '),
            stepNote: (f.derivationSteps && f.derivationSteps[0]) || f.derivationNotes || 'Substitute known values step by step before computing.'
          }))
        : [],
      concreteBridge: allow('explanation_scaffolding') && (b.practicalApplications?.[0] || b.workedExamples?.[0]?.title)
        ? `Real-World Anchor: ${b.practicalApplications?.[0] || b.workedExamples?.[0]?.title}`
        : null,
      writingPromptScaffolds: useHints
        ? (b.quizItems?.length ? b.quizItems : (b.practiceQuestions || [])).map((q) => ({
            questionText: q.questionText,
            starterFrame: flags.writingScaffolds
              ? 'Try structuring your answer as: "First, ... Because of this, ... Therefore, ..."'
              : (q.hint || null)
          }))
        : [],
      visualFocusFirst: useVisualFocus,
      suggestedAudioRate: useSlowerAudio ? 0.9 : 1.0,
      audioNarrationText: b.audioReadyScript || `${b.title}. ${b.learningObjective || ''} ${b.explanation || ''}`.trim(),
      personalizationApplied: {
        allowedScope: [...allowedScope],
        appliedAdaptations,
        contextStrategies: b.personalization?.context?.strategies || []
      }
    };

    return {
      ...b,
      adaptedPresentation
    };
  });

  return {
    ...subtopicPayload,
    learningBlocks: adaptedLearningBlocks,
    studentAdaptation: {
      hasCompletedProfile: completed,
      preferredLanguage: cnvProfile?.languageContext?.preferredLanguage || 'en',
      flags,
      activeDimensions,
      curriculumIntegrityNotice: 'Canonical concepts, formulas, terminology, and depth preserved identically across all learners; only scope-permitted scaffolding and presentation adapt.'
    }
  };
}

async function getStudentCNVProfile(userId) {
  return CNVProfile.findOne({ studentId: userId });
}

module.exports = {
  adaptSubtopicForStudent,
  getStudentCNVProfile
};
