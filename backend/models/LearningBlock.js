const mongoose = require('mongoose');

const cnvDimensionDescriptorSchema = new mongoose.Schema({
  demandLevel: {
    type: String,
    enum: ['minimal', 'low', 'moderate', 'high'],
    default: 'low'
  },
  reason: { type: String, default: '' },
  evidence: { type: String, default: '' },
  appliesTo: { type: String, default: 'whole_block' },
  confidence: { type: Number, default: 0.8 },
  transformationHooks: [{ type: String }]
}, { _id: false });

const cognitiveDemand12Schema = new mongoose.Schema({
  phonologicalProcessing: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  languageComprehension: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  readingAndDecoding: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  writtenExpression: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  numericalProcessing: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  workingMemory: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  attentionRegulation: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  executiveFunction: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  processingSpeedAndAutomaticity: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  fluidReasoningAndTransfer: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  visualSpatialProcessing: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  sensoryAndAccessSupport: { type: cnvDimensionDescriptorSchema, default: () => ({}) },
  componentDemands: [{
    _id: false,
    componentType: String,
    componentTitle: String,
    primaryCnvs: [String],
    demandLevel: { type: String, enum: ['minimal', 'low', 'moderate', 'high'], default: 'moderate' },
    reason: String,
    evidence: String,
    confidence: { type: Number, default: 0.8 }
  }],
  transformationReadiness: {
    supportsSentenceSegmentation: { type: Boolean, default: true },
    supportsAudioScript: { type: Boolean, default: true },
    supportsStepChunking: { type: Boolean, default: false },
    supportsVisualWalkthrough: { type: Boolean, default: false },
    supportsIntermediateCalculations: { type: Boolean, default: false },
    supportsConcreteScaffolding: { type: Boolean, default: false }
  },
  estimatedMinutes: { type: Number, default: 6 }
}, { _id: false });

const cnvMetadataSummarySchema = new mongoose.Schema({
  textComplexity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  conceptualAbstractionLevel: { type: String, enum: ['concrete', 'moderate', 'abstract'], default: 'moderate' },
  sequentialStepsCount: { type: Number, default: 0 },
  informationDensity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  visualDependency: { type: String, enum: ['low', 'medium', 'high'], default: 'low' },
  numericalComplexity: { type: String, enum: ['none', 'low', 'medium', 'high'], default: 'none' },
  prerequisiteDependency: { type: String, enum: ['none', 'moderate', 'high'], default: 'none' },
  vocabularyComplexity: { type: String, enum: ['basic', 'intermediate', 'advanced'], default: 'intermediate' },
  interactionRequirements: [{ type: String }],
  estimatedCognitiveDemand: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  estimatedMinutes: { type: Number, default: 6 }
}, { _id: false });

const learningBlockSchema = new mongoose.Schema({
  blockId: { type: String, required: true, trim: true },
  documentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
    required: true
  },
  templateId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'MasterLearningTemplate',
    default: null
  },
  chapterId: { type: String, default: null },
  subtopicId: { type: String, default: null },
  subtopic: { type: String, default: '', trim: true },
  scope: {
    type: String,
    enum: ['institution', 'class', 'private'],
    required: true
  },
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null
  },
  ownerUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  targetClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  orderIndex: { type: Number, default: 0 },
  title: { type: String, required: true, trim: true, maxlength: 220 },
  blockType: {
    type: String,
    enum: [
      'concept_foundation',
      'detailed_explanation',
      'process_walkthrough',
      'formula_derivation',
      'worked_example',
      'concept_comparison',
      'visual_interpretation',
      'real_world_application',
      'misconception_correction',
      'problem_solving_practice',
      'retrieval_revision',
      'worked_mastery',
      'visual_exploration',
      'application_synthesis',
      'revision_check'
    ],
    default: 'concept_foundation'
  },
  subject: { type: String, default: null },
  gradeOrLevel: { type: String, default: null },
  chapterTitle: { type: String, default: null },

  linkedConceptIds: [{ type: String }],
  linkedConceptNames: [{ type: String }],
  prerequisiteConceptIds: [{ type: String }],
  prerequisites: [{
    _id: false,
    conceptId: String,
    title: String,
    reason: String
  }],

  learningObjective: { type: String, default: '' },
  learningObjectives: [{ type: String }],
  explanation: { type: String, required: true },
  sourceDerivedSummary: { type: String, default: '' },
  aiSupplementaryExplanation: { type: String, default: '' },

  keyTerminology: [{
    _id: false,
    term: String,
    definition: String,
    sourceDerived: { type: Boolean, default: true }
  }],
  stepByStepExplanation: [{ type: String }],
  workedExamples: [{
    _id: false,
    title: String,
    problemStatement: String,
    solutionSteps: [String]
  }],
  formulasAndDerivations: [{
    _id: false,
    title: String,
    expression: String,
    variables: [{ _id: false, symbol: String, meaning: String }],
    derivationNotes: String
  }],
  visualReferences: [{
    _id: false,
    visualId: String,
    assetType: { type: String, enum: ['diagram', 'table', 'mermaid'], default: 'diagram' },
    caption: String,
    description: String,
    imageFilename: { type: String, default: null },
    tableData: {
      headers: [String],
      rows: [[String]]
    },
    mermaidDiagram: { type: String, default: null },
    pageNumber: Number
  }],
  misconceptionsAndCorrections: [{
    _id: false,
    misconception: String,
    correction: String
  }],
  practicalApplications: [{ type: String }],
  practiceQuestions: [{
    _id: false,
    questionText: String,
    questionType: String,
    answerOrSolution: String,
    solutionSource: { type: String, default: 'none' }
  }],
  audioReadyScript: { type: String, default: '' },
  audioTranscriptSegments: [{
    _id: false,
    startLabel: String,
    startSec: { type: Number, default: 0 },
    endSec: { type: Number, default: 0 },
    text: String
  }],
  audioAsset: {
    status: { type: String, enum: ['not_generated', 'ready', 'failed'], default: 'not_generated' },
    storageFilename: { type: String, default: null },
    mimeType: { type: String, default: 'audio/wav' },
    contentHash: { type: String, default: null },
    language: { type: String, default: 'en' },
    durationEstimateSec: { type: Number, default: 0 },
    errorMessage: { type: String, default: null },
    generatedAt: { type: Date, default: null }
  },
  visualAssets: [{
    _id: false,
    assetId: String,
    assetType: { type: String, enum: ['svg', 'image', 'diagram', 'table'], default: 'svg' },
    diagramKind: { type: String, default: 'concept_map' },
    caption: String,
    svgMarkup: { type: String, default: '' },
    imageUrl: { type: String, default: null },
    imageFilename: { type: String, default: null },
    labels: [String],
    sourceConceptIds: [String],
    contentHash: String,
    generationVersion: { type: String, default: 'v1.0-svg-kg' }
  }],
  structuredSections: [{
    _id: false,
    heading: String,
    summaryLine: String,
    paragraphs: [String],
    keyTerms: [{ _id: false, term: String, definition: String }],
    exampleHighlight: String
  }],
  conciseSummary: {
    keyTakeaways: [String],
    hierarchyNodes: [{ _id: false, topic: String, points: [String] }],
    quickFormulaPins: [String]
  },
  comparisonTable: {
    title: { type: String, default: '' },
    headers: [String],
    rows: [[String]],
    caption: { type: String, default: '' }
  },
  structuredFormulas: [{
    _id: false,
    title: String,
    expression: String,
    units: String,
    variables: [{ _id: false, symbol: String, meaning: String, unit: String }],
    substitutionExample: String,
    derivationSteps: [String],
    finalResult: String
  }],
  workedExampleStruct: [{
    _id: false,
    title: String,
    givenValues: [String],
    problemStatement: String,
    steps: [{ _id: false, stepNumber: Number, operation: String, reasoning: String }],
    finalAnswer: String,
    units: String
  }],
  processStages: [{
    _id: false,
    stageNumber: Number,
    title: String,
    description: String,
    outcome: String
  }],
  narrativeStory: {
    setting: { type: String, default: '' },
    narrativeText: { type: String, default: '' },
    paragraphs: [String],
    conceptTakeaway: { type: String, default: '' }
  },
  guidedPracticeHints: [{
    _id: false,
    stepHint: String,
    checkPrompt: String,
    feedback: String
  }],
  quizItems: [{
    _id: false,
    questionText: String,
    questionType: { type: String, default: 'mcq' },
    options: [String],
    correctOption: String,
    hint: String,
    feedbackCorrect: String,
    feedbackIncorrect: String,
    explanation: String
  }],
  independentQuizItems: [{
    _id: false,
    questionText: String,
    options: [String],
    correctOption: String,
    explanation: String
  }],
  recallItems: {
    flashcards: [{ _id: false, front: String, back: String, conceptId: String }],
    keyFacts: [String],
    retrievalPrompts: [String]
  },
  realWorldScenarios: [{
    _id: false,
    title: String,
    context: String,
    application: String,
    conceptLink: String
  }],

  // Multiformat & 12-CNV Suitability Metadata
  format: {
    type: String,
    enum: [
      'detailed_explanation',
      'concise_summary',
      'story_narrative',
      'diagram_visual',
      'audio_lesson',
      'worked_example',
      'formula_derivation',
      'process_walkthrough',
      'comparison_table',
      'guided_practice',
      'independent_quiz',
      'recall_application'
    ],
    default: 'detailed_explanation'
  },
  instructionalPurpose: {
    type: String,
    enum: ['acquire', 'summarize', 'narrate', 'visualize', 'visual_concept_explanation', 'listen', 'work_through', 'derive_formula', 'walkthrough', 'compare', 'practice', 'assess', 'apply'],
    default: 'acquire'
  },
  gradeRange: { type: String, default: 'all' },
  language: { type: String, default: 'en' },
  difficultyLevel: { type: Number, min: 1, max: 5, default: 2 },

  // Mandatory Explicit Personalization Scope & Context Layer
  personalization: {
    scope: [{ type: String }],
    context: {
      supportedCNVs: [{ type: String }],
      strategies: [{ type: String }],
      gradeRange: [{ type: Number }],
      language: [{ type: String }],
      prerequisites: [{ type: String }],
      cognitiveDemands: { type: mongoose.Schema.Types.Mixed, default: {} },
      accessibilityRequirements: [{ type: String }],
      evidenceRequirements: {
        minConfidence: { type: Number, default: 0.28 },
        requireSufficientEvidence: { type: Boolean, default: true }
      },
      cnvCriteriaChecklist: [{ type: String }],
      sourceConceptIds: [{ type: String }]
    }
  },
  mermaidTopicGraph: { type: String, default: '' },
  assetReferences: [{
    _id: false,
    assetId: String,
    assetKind: { type: String, enum: ['svg', 'image', 'audio'], default: 'svg' },
    urlOrFilename: String,
    contentHash: String
  }],
  sourceReferences: [{
    _id: false,
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument' },
    pageNumber: Number,
    conceptIds: [String],
    excerpt: String
  }],
  generationVersion: { type: String, default: 'v2.0-multiformat-assets' },
  teacherApproved: { type: Boolean, default: false },
  supportedCnvs: [{
    _id: false,
    dimensionKey: { type: String, required: true },
    relevance: { type: Number, min: 0, max: 1, default: 0.5 },
    rationale: { type: String, default: '' }
  }],
  cnvCoverageMap: {
    phonologicalProcessing: { type: Number, min: 0, max: 1, default: 0.2 },
    languageComprehension: { type: Number, min: 0, max: 1, default: 0.5 },
    readingAndDecoding: { type: Number, min: 0, max: 1, default: 0.4 },
    writtenExpression: { type: Number, min: 0, max: 1, default: 0.2 },
    numericalProcessing: { type: Number, min: 0, max: 1, default: 0.2 },
    workingMemory: { type: Number, min: 0, max: 1, default: 0.4 },
    attentionRegulation: { type: Number, min: 0, max: 1, default: 0.4 },
    executiveFunction: { type: Number, min: 0, max: 1, default: 0.4 },
    processingSpeedAndAutomaticity: { type: Number, min: 0, max: 1, default: 0.3 },
    fluidReasoningAndTransfer: { type: Number, min: 0, max: 1, default: 0.4 },
    visualSpatialProcessing: { type: Number, min: 0, max: 1, default: 0.3 },
    sensoryAndAccessSupport: { type: Number, min: 0, max: 1, default: 0.4 }
  },

  sourcePages: [{ type: Number }],
  sourceEvidence: [{
    _id: false,
    pageNumber: Number,
    excerpt: String,
    extractionMethod: { type: String, default: 'native_pdf' }
  }],

  cognitiveDemand: {
    type: cognitiveDemand12Schema,
    default: () => ({})
  },
  cnvMetadata: {
    type: cnvMetadataSummarySchema,
    default: () => ({})
  },
  generationMethod: {
    type: String,
    enum: ['llm_groq', 'deterministic_synthesis'],
    default: 'deterministic_synthesis'
  },
  reviewStatus: {
    type: String,
    enum: ['unreviewed', 'verified', 'corrected', 'rejected'],
    default: 'unreviewed'
  },
  publicationState: {
    type: String,
    enum: ['draft', 'approved', 'published', 'archived'],
    default: 'draft'
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  teacherNotes: { type: String, default: '', maxlength: 1000 }
}, { timestamps: true });

learningBlockSchema.index({ documentId: 1, subtopicId: 1, orderIndex: 1 });
learningBlockSchema.index({ documentId: 1, blockId: 1 }, { unique: true });
learningBlockSchema.index({ linkedConceptIds: 1 });
learningBlockSchema.index({ scope: 1, institutionId: 1, targetClassIds: 1, publicationState: 1 });

module.exports = mongoose.model('LearningBlock', learningBlockSchema);
