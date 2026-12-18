const mongoose = require('mongoose');

const cnvDimensionProfileSchema = new mongoose.Schema({
  dimensionId: { type: Number, min: 1, max: 12, required: true },
  dimensionKey: { type: String, required: true },
  name: { type: String, required: true },
  definition: { type: String, required: true },
  category: { type: String, enum: ['academic_literacy', 'numeracy', 'cognitive_executive', 'reasoning_spatial', 'sensory_access'], required: true },
  isSupportDimensionOnly: { type: Boolean, default: false },
  learningSupportNeedIndex: { type: Number, min: 0, max: 100, default: null },
  evidenceConfidence: { type: Number, min: 0, max: 1, default: 0 },
  evidenceStatus: {
    type: String,
    enum: ['insufficient_evidence', 'provisional_sufficient', 'sufficient_evidence'],
    default: 'insufficient_evidence'
  },
  performanceIndex: { type: Number, min: 0, max: 100, default: null },
  supportNeedIndex: { type: Number, min: 0, max: 100, default: null },
  abilityEstimate: { type: Number, default: null },
  confidence: { type: Number, min: 0, max: 1, default: 0 },
  evidenceCount: { type: Number, default: 0 },
  evidenceQuality: { type: Number, min: 0, max: 1, default: 0 },
  contextValidity: { type: Boolean, default: true },
  trend: { type: String, enum: ['baseline', 'improving', 'stable', 'declining', 'insufficient_history'], default: 'baseline' },
  assessmentStatus: {
    type: String,
    enum: ['not_started', 'in_progress', 'provisional', 'sufficient_evidence'],
    default: 'not_started'
  },
  performanceEvidence: {
    score01: { type: Number, default: null },
    weightSum: { type: Number, default: 0 },
    observationCount: { type: Number, default: 0 },
    summary: { type: String, default: '' }
  },
  behavioralEvidence: {
    score01: { type: Number, default: null },
    weightSum: { type: Number, default: 0 },
    observationCount: { type: Number, default: 0 },
    normalizedLatencyZ: { type: Number, default: null },
    signals: [{ type: String }]
  },
  learningResponseEvidence: {
    score01: { type: Number, default: null },
    weightSum: { type: Number, default: 0 },
    observationCount: { type: Number, default: 0 },
    signals: [{ type: String }]
  },
  contextualEvidence: {
    validityMultiplier: { type: Number, default: 1 },
    interruptionsExcluded: [{ type: String }],
    modalityNotes: [{ type: String }]
  },
  supportingTaskIds: [{ type: String }],
  excludedObservations: [{
    _id: false,
    source: String,
    reason: String
  }],
  recommendedAdaptations: [{ type: String }],
  scoringModelVersion: { type: String, default: 'EF-CSE-v1.0-provisional' },
  evidenceSignals: {
    directTaskScore01: { type: Number, default: null },
    behavioralSignals: [{ type: String }],
    accessibilitySignals: [{ type: String }],
    technicalNoiseExcluded: [{ type: String }]
  },
  educationalInterpretation: { type: String, default: '' },
  supportRecommendations: [{ type: String }],
  observedErrorPatterns: [{ type: String }],
  identifiedBarriers: [{ type: String }],
  scoringVersion: { type: String, default: 'EF-CSE-v1.0-provisional' },
  calculationExplanation: { type: String, default: 'Not yet assessed.' },
  calibrationNotice: {
    type: String,
    default: 'Provisional Stage 1 educational learning-profile indicator; not a clinical or diagnostic measure.'
  }
}, { _id: false });

const reviewMetadataSchema = new mongoose.Schema({
  status: { type: String, enum: ['pending', 'reviewed', 'acknowledged'], default: 'pending' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewerName: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  notes: { type: String, default: '', maxlength: 800 }
}, { _id: false });

const cnvProfileSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  latestSessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AssessmentSession',
    default: null
  },
  profileVersion: { type: Number, default: 1 },
  assessmentStage: { type: String, default: 'stage_1' },
  generationSource: { type: String, enum: ['automatic_assessment'], default: 'automatic_assessment' },
  scoringVersion: { type: String, default: 'v2.1-stage1-demo' },
  personalizationContractVersion: { type: String, default: '1.1' },
  assessmentCompletionStatus: {
    type: String,
    enum: ['not_started', 'in_progress', 'completed'],
    default: 'not_started'
  },
  gradeContext: {
    gradeBand: { type: String, default: null },
    grade: { type: String, default: null },
    age: { type: Number, default: null },
    boardOrCurriculum: { type: String, default: null },
    educationalExposure: { type: String, default: 'standard' }
  },
  languageContext: {
    preferredLanguage: { type: String, default: 'en' },
    languagesSpoken: [{ type: String }],
    instructionLanguage: { type: String, default: 'en' }
  },
  accessibilityRequirements: [{ type: String }],
  dimensions: [cnvDimensionProfileSchema],
  learningSupportPlan: [{ type: String }],
  teacherReview: {
    type: reviewMetadataSchema,
    default: () => ({ status: 'pending' })
  },
  parentReview: {
    type: reviewMetadataSchema,
    default: () => ({ status: 'pending' })
  },
  studentFriendlySummary: {
    headline: { type: String, default: 'Your learning style profile is ready.' },
    strengthHighlights: [{ type: String }],
    studyStyleNotes: [{ type: String }],
    inferredLanguages: [{ type: String }],
    preferredModeLabel: { type: String, default: 'Balanced visual and guided learning' }
  },
  nextRecommendedAction: { type: String, default: 'Complete the initial Universal Learning Profile Assessment.' },
  lastAssessedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('CNVProfile', cnvProfileSchema);
