const { CNV_DIMENSIONS } = require('../assessment/cnvCatalogService');

const CNV_TUTOR_PEDAGOGY_MAP = {
  phonologicalProcessing: {
    supportRule: 'Offer clear syllable/pronunciation cues for technical terminology and spoken-style clarity; never treat speech-to-text accent errors as conceptual difficulty.',
    preferredFormats: ['audio_lesson', 'story_narrative']
  },
  languageComprehension: {
    supportRule: 'Define unfamiliar academic terms in plain everyday language before deep explanation, use short clear sentences, and include brief comprehension checks.',
    preferredFormats: ['story_narrative', 'concise_summary']
  },
  readingAndDecoding: {
    supportRule: 'Format text in short scannable paragraphs with highlighted key terms, avoid walls of prose, and remind the student voice narration is available.',
    preferredFormats: ['concise_summary', 'audio_lesson']
  },
  writtenExpression: {
    supportRule: 'Provide structured answer frames when asking the student to reply, accept short or spoken answers gracefully, and separate expression ease from understanding.',
    preferredFormats: ['guided_practice', 'concise_summary']
  },
  numericalProcessing: {
    supportRule: 'Break quantitative reasoning and equations into explicit intermediate steps, state what every variable means, and anchor formulas in a concrete number example first.',
    preferredFormats: ['worked_example', 'formula_derivation']
  },
  workingMemory: {
    supportRule: 'Deliver explanations in small numbered steps (2-4 per chunk), avoid introducing too many ideas at once, and recap intermediate conclusions cleanly.',
    preferredFormats: ['concise_summary', 'diagram_visual']
  },
  attentionRegulation: {
    supportRule: 'Keep explanations crisp, focused, and free of tangential filler; place one gentle checkpoint at a natural stopping point.',
    preferredFormats: ['diagram_visual', 'concise_summary']
  },
  executiveFunction: {
    supportRule: 'State a clear plan/sequence up front (Concept -> Rule -> Example -> Check), label ordered steps clearly, and connect multi-part tasks logically.',
    preferredFormats: ['guided_practice', 'worked_example']
  },
  processingSpeedAndAutomaticity: {
    supportRule: 'Use an unhurried, pressure-free tone prioritizing depth and conceptual accuracy over speed; avoid rushing the learner.',
    preferredFormats: ['concise_summary', 'worked_example']
  },
  fluidReasoningAndTransfer: {
    supportRule: 'Connect rules to unfamiliar/real-world situations, explain why principles apply (cause and effect), and scaffold transfer gently.',
    preferredFormats: ['story_narrative', 'worked_example']
  },
  visualSpatialProcessing: {
    supportRule: 'Describe spatial structure, models, diagrams, and relationships vividly and pair ideas with comparison tables or diagram blocks.',
    preferredFormats: ['diagram_visual', 'comparison_table']
  },
  sensoryAndAccessSupport: {
    supportRule: 'Respect accessibility preferences (clear visual density, concise voice_text ready for TTS, high-readability structure) as presentation support, never as ability limits.',
    preferredFormats: ['audio_lesson', 'diagram_visual']
  }
};

const STRATEGY_CATALOG = [
  'step_by_step',
  'simpler_explanation',
  'analogy',
  'real_world_example',
  'diagram_oriented',
  'mathematical_derivation',
  'comparison_with_familiar',
  'guided_problem_solving',
  'comprehension_check'
];

/**
 * Extracts validated CNV educational context strictly from existing EF-CSE CNVProfile.
 * Never invents scores or confidence values when unavailable.
 */
function interpretCnvProfileForTutor(cnvProfile) {
  const catalogByKey = new Map(CNV_DIMENSIONS.map((d) => [d.dimensionKey, d]));
  const hasCompletedAssessment = cnvProfile?.assessmentCompletionStatus === 'completed';
  const rawDims = Array.isArray(cnvProfile?.dimensions) ? cnvProfile.dimensions : [];
  const dimByKey = new Map(rawDims.map((d) => [d.dimensionKey, d]));

  const dimensions = CNV_DIMENSIONS.map((cat) => {
    const stored = dimByKey.get(cat.dimensionKey);
    const score = stored?.learningSupportNeedIndex ?? stored?.supportNeedIndex ?? null;
    const confidence = stored?.evidenceConfidence ?? stored?.confidence ?? null;
    const evidenceStatus = stored?.evidenceStatus || stored?.assessmentStatus || (score !== null && score !== undefined ? 'sufficient_evidence' : 'insufficient_evidence');
    const sufficient = score !== null && score !== undefined && evidenceStatus !== 'insufficient_evidence' && (confidence == null || Number(confidence) >= 0.25);
    const pedagogy = CNV_TUTOR_PEDAGOGY_MAP[cat.dimensionKey] || {};

    return {
      dimensionId: cat.dimensionId,
      dimensionKey: cat.dimensionKey,
      name: cat.name,
      score,
      confidence,
      evidenceStatus,
      isSupportDimensionOnly: Boolean(cat.isSupportDimensionOnly),
      sufficient,
      evidenceSummary: stored?.performanceEvidence?.summary || stored?.calculationExplanation || null,
      adaptationGuidance: stored?.supportRecommendations?.[0] || cat.supportAction,
      observedErrorPatterns: stored?.observedErrorPatterns || [],
      tutorRule: pedagogy.supportRule || cat.supportAction,
      preferredFormats: pedagogy.preferredFormats || ['detailed_explanation']
    };
  });

  const sortedByNeed = dimensions
    .filter((d) => d.sufficient && d.score != null)
    .sort((a, b) => (b.score * (b.confidence ?? 0.5)) - (a.score * (a.confidence ?? 0.5)));

  // Priority support areas (>= 30 LSNI, or top 2 if student's assessed scores are mostly moderate 20-29)
  let activeSupports = sortedByNeed.filter((d) => d.score >= 30);
  if (activeSupports.length === 0) {
    activeSupports = sortedByNeed.filter((d) => d.score >= 20).slice(0, 3);
  }

  // Cognitive strengths (lowest support need dimensions + explicit studentFriendlySummary highlights)
  const strengths = sortedByNeed
    .slice()
    .sort((a, b) => a.score - b.score)
    .filter((d) => d.score <= 22)
    .slice(0, 4);

  const accessibilityPreferences = Array.isArray(cnvProfile?.accessibilityRequirements)
    ? [...new Set(cnvProfile.accessibilityRequirements.map(String))]
    : [];

  const friendlySummary = cnvProfile?.studentFriendlySummary || {};
  const supportPlan = Array.isArray(cnvProfile?.learningSupportPlan) ? cnvProfile.learningSupportPlan.filter(Boolean) : [];

  const preferredModality = accessibilityPreferences.includes('benefited_from_audio_narration')
    ? (friendlySummary.preferredModeLabel || 'audio_and_visual_supported')
    : (friendlySummary.preferredModeLabel || activeSupports[0]?.preferredFormats?.[0] || 'balanced');

  const instructionalDirectives = activeSupports.slice(0, 5).map((d) => ({
    dimensionKey: d.dimensionKey,
    dimensionName: d.name,
    supportNeedIndex: Math.round(d.score),
    confidence: d.confidence != null ? Number(Number(d.confidence).toFixed(2)) : null,
    directive: `${d.tutorRule} (Support guide: ${d.adaptationGuidance})`
  }));

  if (accessibilityPreferences.length > 0) {
    instructionalDirectives.push({
      dimensionKey: 'sensoryAndAccessSupport',
      dimensionName: catalogByKey.get('sensoryAndAccessSupport').name,
      supportNeedIndex: null,
      confidence: null,
      directive: `Accessibility preferences recorded: ${accessibilityPreferences.join(', ')}. Keep responses clean, uncluttered, and voice-ready.`
    });
  }

  return {
    available: hasCompletedAssessment && rawDims.length > 0,
    assessmentCompletionStatus: cnvProfile?.assessmentCompletionStatus || 'not_started',
    scoringVersion: cnvProfile?.scoringVersion || null,
    gradeContext: cnvProfile?.gradeContext || null,
    languageContext: cnvProfile?.languageContext || null,
    accessibilityPreferences,
    preferredModality,
    supportPlan,
    studentFriendlySummary: {
      headline: friendlySummary.headline || null,
      strengthHighlights: friendlySummary.strengthHighlights || strengths.map((s) => s.name),
      studyStyleNotes: friendlySummary.studyStyleNotes || [],
      inferredLanguages: friendlySummary.inferredLanguages || [],
      preferredModeLabel: friendlySummary.preferredModeLabel || null
    },
    dimensions,
    strengths: strengths.map((d) => ({
      dimensionKey: d.dimensionKey,
      name: d.name,
      supportNeedIndex: Math.round(d.score),
      confidence: d.confidence != null ? Number(Number(d.confidence).toFixed(2)) : null
    })),
    activeSupports: activeSupports.slice(0, 5).map((d) => ({
      dimensionKey: d.dimensionKey,
      name: d.name,
      score: Math.round(d.score),
      confidence: d.confidence != null ? Number(Number(d.confidence).toFixed(2)) : null,
      preferredFormats: d.preferredFormats,
      guidance: d.adaptationGuidance
    })),
    instructionalDirectives,
    nonClinicalReminder: 'EF-CSE scores indicate provisional instructional support needs only—never intelligence limits or clinical diagnoses.'
  };
}

/**
 * Classifies student intent and chooses an adaptive pedagogical strategy without repeating prior failed ones.
 */
function selectTeachingStrategy({ messageText = '', cnvSummary = {}, lastStrategiesUsed = [], hasFormulas = false, hasVisuals = false }) {
  const q = String(messageText || '').toLowerCase();
  const recentSet = new Set((lastStrategiesUsed || []).slice(-3));

  const wantsSimple = /(don'?t understand|didn'?t understand|confused|simpler|simple words|explain again|not clear|samajh nahi|स[मझ]|आसान|सरल)/i.test(q);
  const wantsExample = /(example|real[- ]?world|instance|udaaharan|उदाहरण|misal|apply|application)/i.test(q);
  const wantsVisual = /(diagram|visual|picture|show me|imagine|draw|table|figure|graph|चित्र|दिखा)/i.test(q);
  const wantsFormulaWhy = /(why.*formula|derive|derivation|proof|how did we get|kahan se aaya|क्यों.*सूत्र|व्युत्पत्ति)/i.test(q);
  const wantsStepHelp = /(step\s*\d+|second step|this step|next step|solve|calculate|numerical|problem|sum|equation|हल|कैसे)/i.test(q);
  const wantsAnotherWay = /(another way|different way|other explanation|or tarah|किसी और तरह|दूसरा तरीका)/i.test(q);
  const wantsShort = /(short answer|briefly|tl;?dr|quick summary|only answer|संक्षेप|जल्दी)/i.test(q);
  const asksWhy = /^(why\b|क्यों\b|kyun\b)/i.test(q.trim());

  let responseType = 'explanation';
  let chosen = 'step_by_step';
  let studentRequestedAdaptation = false;

  if (wantsFormulaWhy) {
    responseType = 'clarification';
    chosen = 'mathematical_derivation';
    studentRequestedAdaptation = true;
  } else if (wantsVisual) {
    responseType = 'clarification';
    chosen = 'diagram_oriented';
    studentRequestedAdaptation = true;
  } else if (wantsExample) {
    responseType = 'clarification';
    chosen = 'real_world_example';
    studentRequestedAdaptation = true;
  } else if (wantsStepHelp || /\d+\s*[\+\-\*\/\^=]|find\s+the|calculate|how many|determine/i.test(q)) {
    responseType = wantsStepHelp && !wantsAnotherWay ? 'problem_solution' : 'problem_solution';
    chosen = 'guided_problem_solving';
  } else if (wantsSimple || wantsAnotherWay || asksWhy) {
    responseType = 'clarification';
    studentRequestedAdaptation = true;
    const dominantKeys = new Set((cnvSummary.activeSupports || []).map((s) => s.dimensionKey));
    const candidates = [
      dominantKeys.has('visualSpatialProcessing') || hasVisuals ? 'diagram_oriented' : null,
      dominantKeys.has('languageComprehension') ? 'analogy' : null,
      'simpler_explanation',
      'analogy',
      'real_world_example',
      'comparison_with_familiar',
      'step_by_step'
    ].filter(Boolean);
    chosen = candidates.find((c) => !recentSet.has(c)) || candidates[0];
  } else {
    const dominantKey = cnvSummary.activeSupports?.[0]?.dimensionKey;
    if (dominantKey === 'visualSpatialProcessing' && hasVisuals) chosen = 'diagram_oriented';
    else if (dominantKey === 'fluidReasoningAndTransfer') chosen = 'analogy';
    else if (dominantKey === 'numericalProcessing' && hasFormulas) chosen = 'step_by_step';
    else if (dominantKey === 'languageComprehension') chosen = 'simpler_explanation';
    else chosen = 'step_by_step';
  }

  return {
    responseType,
    strategy: STRATEGY_CATALOG.includes(chosen) ? chosen : 'step_by_step',
    studentRequestedAdaptation,
    conciseMode: wantsShort
  };
}

/**
 * Recommends an alternative teacher-approved learning block when student asks for a different explanation or struggles.
 */
function recommendAlternativeBlock({ strategy, cnvSummary, availableBlocks = [], currentBlockId = null }) {
  if (!Array.isArray(availableBlocks) || availableBlocks.length === 0) return null;

  const formatPriorityByStrategy = {
    diagram_oriented: ['diagram_visual', 'comparison_table', 'concise_summary'],
    mathematical_derivation: ['worked_example', 'formula_derivation', 'detailed_explanation'],
    guided_problem_solving: ['worked_example', 'guided_practice', 'detailed_explanation'],
    real_world_example: ['story_narrative', 'worked_example', 'detailed_explanation'],
    analogy: ['story_narrative', 'diagram_visual', 'concise_summary'],
    simpler_explanation: ['concise_summary', 'story_narrative', 'audio_lesson'],
    comparison_with_familiar: ['comparison_table', 'diagram_visual', 'concise_summary'],
    step_by_step: ['worked_example', 'concise_summary', 'detailed_explanation']
  };

  const preferredOrder = [
    ...(formatPriorityByStrategy[strategy] || []),
    ...(cnvSummary?.activeSupports?.[0]?.preferredFormats || []),
    'concise_summary',
    'diagram_visual',
    'story_narrative',
    'worked_example',
    'audio_lesson'
  ];

  const nonCurrent = availableBlocks.filter((b) => String(b.blockId) !== String(currentBlockId || ''));
  const pool = nonCurrent.length ? nonCurrent : availableBlocks;

  for (const fmt of preferredOrder) {
    const match = pool.find((b) => (b.format || b.blockType) === fmt);
    if (match) {
      return {
        blockId: match.blockId,
        format: match.format || match.blockType,
        title: match.title,
        reason: `Recommended ${String(match.format || match.blockType).replace(/_/g, ' ')} view matching your question and CNV support preferences.`
      };
    }
  }
  return null;
}

module.exports = {
  CNV_TUTOR_PEDAGOGY_MAP,
  STRATEGY_CATALOG,
  interpretCnvProfileForTutor,
  selectTeachingStrategy,
  recommendAlternativeBlock
};
