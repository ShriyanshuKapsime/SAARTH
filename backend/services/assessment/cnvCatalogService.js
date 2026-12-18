const CNV_DIMENSIONS = [
  {
    dimensionId: 1,
    dimensionKey: 'phonologicalProcessing',
    name: 'Phonological Processing',
    definition: 'Speech-sound awareness, blending, segmentation and sound manipulation.',
    category: 'academic_literacy',
    moduleId: 'A',
    isSupportDimensionOnly: false,
    adaptationKeys: ['syllableAndPronunciationCues', 'audioScriptSupport'],
    interpretStrength: 'Comfortable blending, segmenting, and recognizing spoken sound patterns.',
    interpretSupport: 'Benefits from spoken term pronunciation cues and syllable previews for unfamiliar vocabulary.',
    supportAction: 'Pair new academic vocabulary with clickable audio pronunciation and syllable breakdowns.'
  },
  {
    dimensionId: 2,
    dimensionKey: 'languageComprehension',
    name: 'Language Comprehension',
    definition: 'Receptive language, vocabulary understanding, and instruction comprehension.',
    category: 'academic_literacy',
    moduleId: 'A',
    isSupportDimensionOnly: false,
    adaptationKeys: ['plainLanguageBridge', 'vocabularyPreviewCards'],
    interpretStrength: 'Strong grasp of vocabulary, instructions, and connected ideas across explanations.',
    interpretSupport: 'Benefits from concise plain-language bridges and upfront key-term definitions before dense text.',
    supportAction: 'Include inline glossary cards and clear instructional context alongside canonical text.'
  },
  {
    dimensionId: 3,
    dimensionKey: 'readingAndDecoding',
    name: 'Reading and Decoding',
    definition: 'Word recognition, decoding accuracy, reading fluency, and text comprehension.',
    category: 'academic_literacy',
    moduleId: 'A',
    isSupportDimensionOnly: false,
    adaptationKeys: ['segmentedParagraphs', 'keyTermHighlighting', 'optionalAudioNarration'],
    interpretStrength: 'Reads and decodes connected academic text accurately and comfortably.',
    interpretSupport: 'Benefits from chunked sentences, highlighted key terms, comfortable line spacing, and optional voice playback.',
    supportAction: 'Segment dense explanations into short readable blocks with highlighted core terms and audio playback.'
  },
  {
    dimensionId: 4,
    dimensionKey: 'writtenExpression',
    name: 'Written Expression',
    definition: 'Spelling, sentence construction, and organized written communication.',
    category: 'academic_literacy',
    moduleId: 'A',
    isSupportDimensionOnly: false,
    adaptationKeys: ['writingScaffolds', 'voiceDictationOption'],
    interpretStrength: 'Communicates ideas clearly in organized, well-connected sentences.',
    interpretSupport: 'Benefits from structured sentence starters, key-point checklists, or voice-assisted drafting.',
    supportAction: 'Provide optional sentence frames and answer checklists for open-ended practice tasks.'
  },
  {
    dimensionId: 5,
    dimensionKey: 'numericalProcessing',
    name: 'Numerical Processing',
    definition: 'Number sense, quantity, proportional magnitude, and mathematical reasoning.',
    category: 'numeracy',
    moduleId: 'B',
    isSupportDimensionOnly: false,
    adaptationKeys: ['expandedFormulaSteps', 'visualQuantityAnchor'],
    interpretStrength: 'Confident reasoning with quantities, number magnitudes, and proportional relationships.',
    interpretSupport: 'Benefits from step-by-step intermediate arithmetic breakdowns and visual quantity diagrams.',
    supportAction: 'Show worked intermediate calculation steps and explicit variable definitions next to formulas.'
  },
  {
    dimensionId: 6,
    dimensionKey: 'workingMemory',
    name: 'Working Memory',
    definition: 'Holding, updating, and mentally organizing multi-step information.',
    category: 'cognitive_executive',
    moduleId: 'C',
    isSupportDimensionOnly: false,
    adaptationKeys: ['pinnedMemoryAnchor', 'microCheckpoints'],
    interpretStrength: 'Retains multi-part sequences and updates information smoothly while solving tasks.',
    interpretSupport: 'Benefits from persistent key-formula pins and compact numbered checkpoints so less needs to be held in mind at once.',
    supportAction: 'Keep key definitions and formulas pinned on screen while breaking tasks into bite-sized checkpoints.'
  },
  {
    dimensionId: 7,
    dimensionKey: 'attentionRegulation',
    name: 'Attention Regulation',
    definition: 'Sustained focus, selective visual scanning, and consistent engagement.',
    category: 'cognitive_executive',
    moduleId: 'D',
    isSupportDimensionOnly: false,
    adaptationKeys: ['focusedTaskBounds', 'reducedVisualClutter'],
    interpretStrength: 'Maintains steady selective focus during visual scanning and multi-step activities.',
    interpretSupport: 'Benefits from clean single-block presentation, clear progress markers, and minimized surrounding distractions.',
    supportAction: 'Present one focused learning block at a time with explicit progress milestones and calm whitespace.'
  },
  {
    dimensionId: 8,
    dimensionKey: 'executiveFunction',
    name: 'Executive Function',
    definition: 'Planning, rule switching, task organization, and cognitive flexibility.',
    category: 'cognitive_executive',
    moduleId: 'C',
    isSupportDimensionOnly: false,
    adaptationKeys: ['explicitSequenceChecklist', 'guidedTransitionCues'],
    interpretStrength: 'Adapts smoothly when task rules shift and organizes steps systematically.',
    interpretSupport: 'Benefits from explicit numbered learning roadmaps and clear transition markers between steps.',
    supportAction: 'Display an ordered checklist (Objective -> Core Concept -> Example -> Quick Check) for every block.'
  },
  {
    dimensionId: 9,
    dimensionKey: 'processingSpeedAndAutomaticity',
    name: 'Processing Speed and Automaticity',
    definition: 'Fluency and accuracy on familiar visual and pattern-matching tasks.',
    category: 'cognitive_executive',
    moduleId: 'D',
    isSupportDimensionOnly: false,
    adaptationKeys: ['selfPacedDelivery', 'noCountdownStress'],
    interpretStrength: 'Processes familiar visual comparisons fluently without sacrificing accuracy.',
    interpretSupport: 'Benefits from self-paced study flow with zero countdown timers and unhurried review checkpoints.',
    supportAction: 'Keep all learning activities strictly untimed and self-paced with clear completion cues.'
  },
  {
    dimensionId: 10,
    dimensionKey: 'fluidReasoningAndTransfer',
    name: 'Fluid Reasoning and Transfer',
    definition: 'Discovering patterns, applying rules, and transferring logic to new situations.',
    category: 'reasoning_spatial',
    moduleId: 'E',
    isSupportDimensionOnly: false,
    adaptationKeys: ['concreteBridgePrompt', 'patternComparisonCue'],
    interpretStrength: 'Identifies underlying patterns cleanly and applies concepts across new contexts.',
    interpretSupport: 'Benefits from seeing concrete everyday examples and comparisons immediately before abstract principles.',
    supportAction: 'Lead with familiar real-world analogies and worked examples before introducing formal abstractions.'
  },
  {
    dimensionId: 11,
    dimensionKey: 'visualSpatialProcessing',
    name: 'Visual-Spatial Processing',
    definition: 'Interpreting diagrams, spatial transformations, and structured visual layouts.',
    category: 'reasoning_spatial',
    moduleId: 'E',
    isSupportDimensionOnly: false,
    adaptationKeys: ['visualFocusFirst', 'structuredDiagramLabels'],
    interpretStrength: 'Interprets visual diagrams, spatial rotations, and structural layouts accurately.',
    interpretSupport: 'Benefits from pairing diagrams with plain textual walkthroughs and clearly labeled table breakdowns.',
    supportAction: 'Place labeled diagrams and structured step-by-step text descriptions side-by-side.'
  },
  {
    dimensionId: 12,
    dimensionKey: 'sensoryAndAccessSupport',
    name: 'Sensory and Access Support',
    definition: 'Presentation, readability, audio, and modality support needs (non-cognitive accessibility indicator).',
    category: 'sensory_access',
    moduleId: 'F',
    isSupportDimensionOnly: true,
    adaptationKeys: ['presentationDefaults', 'audioPreferredMode'],
    interpretStrength: 'Standard visual and text presentation works smoothly with minimal environmental adjustments.',
    interpretSupport: 'Indicates higher benefit from accessibility options such as larger readable text, high contrast, calm spacing, or voice narration.',
    supportAction: 'Pre-apply readable text sizing, calm contrast, and accessible voice narration controls.'
  }
];

const ASSESSMENT_MODULES = [
  {
    moduleId: 'A',
    title: 'Part 1 — Language, Sound & Expression',
    description: 'Phoneme manipulation, reading decoding, same-passage text vs. voice comprehension, and visual scene expression.',
    dimensionKeys: ['phonologicalProcessing', 'languageComprehension', 'readingAndDecoding', 'writtenExpression'],
    estimatedMinutes: 2
  },
  {
    moduleId: 'B',
    title: 'Part 2 — Visual Number Sense & Balance',
    description: 'Unmarked proportional estimation and visual balance reasoning.',
    dimensionKeys: ['numericalProcessing'],
    estimatedMinutes: 1
  },
  {
    moduleId: 'C',
    title: 'Part 3 — Working Memory & Rule Flexibility',
    description: 'Interactive sequence memory and a 2-phase rule-switching challenge.',
    dimensionKeys: ['workingMemory', 'executiveFunction'],
    estimatedMinutes: 1
  },
  {
    moduleId: 'D',
    title: 'Part 4 — Focused Scanning & Visual Fluency',
    description: 'Selective geometric symbol detection and rapid visual matching.',
    dimensionKeys: ['attentionRegulation', 'processingSpeedAndAutomaticity'],
    estimatedMinutes: 1
  },
  {
    moduleId: 'E',
    title: 'Part 5 — Pattern Logic & Spatial Reasoning',
    description: 'Nonverbal pattern matrix discovery and 2D spatial rotation.',
    dimensionKeys: ['fluidReasoningAndTransfer', 'visualSpatialProcessing'],
    estimatedMinutes: 1
  },
  {
    moduleId: 'F',
    title: 'Part 6 — Visual Guide & Support Transfer',
    description: 'Structured step-by-step guide transfer plus implicit learning-modality calibration.',
    dimensionKeys: ['sensoryAndAccessSupport'],
    estimatedMinutes: 1
  }
];

const GRADE_BAND_META = {
  classes_1_2: { title: 'Classes 1–2 Foundation Band', ageRangeLabel: '6–8 years', defaultDifficulty: 1 },
  classes_3_5: { title: 'Classes 3–5 Primary Band', ageRangeLabel: '8–11 years', defaultDifficulty: 2 },
  classes_6_8: { title: 'Classes 6–8 Middle Band', ageRangeLabel: '11–14 years', defaultDifficulty: 3 },
  classes_9_10: { title: 'Classes 9–10 Secondary Band', ageRangeLabel: '14–16 years', defaultDifficulty: 3 },
  classes_11_12: { title: 'Classes 11–12 Senior Secondary Band', ageRangeLabel: '16–18 years', defaultDifficulty: 4 },
  adults: { title: 'Adult & Higher-Education Band', ageRangeLabel: '18+ years', defaultDifficulty: 4 }
};

function resolveGradeBand({ grade, educationalStage, ageRange, age } = {}) {
  const txt = `${grade || ''} ${educationalStage || ''}`.toLowerCase();
  const numMatch = txt.match(/\b(\d{1,2})\b/);
  if (numMatch) {
    const g = parseInt(numMatch[1], 10);
    if (g >= 1 && g <= 2) return 'classes_1_2';
    if (g >= 3 && g <= 5) return 'classes_3_5';
    if (g >= 6 && g <= 8) return 'classes_6_8';
    if (g >= 9 && g <= 10) return 'classes_9_10';
    if (g >= 11 && g <= 12) return 'classes_11_12';
  }
  if (/adult|college|undergrad|postgrad|professional|university|b\.?tech|b\.?sc|b\.?a\b/i.test(txt)) {
    return 'adults';
  }
  if (age && Number(age) >= 18) return 'adults';
  if (ageRange === '18_to_24' || ageRange === '25_plus') return 'adults';
  if (ageRange === 'under_13') return 'classes_3_5';
  if (ageRange === '13_to_17') return 'classes_9_10';
  return 'classes_6_8';
}

module.exports = {
  CNV_DIMENSIONS,
  ASSESSMENT_MODULES,
  GRADE_BAND_META,
  resolveGradeBand
};