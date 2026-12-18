const mongoose = require('mongoose');

const selectedBlockTraceSchema = new mongoose.Schema({
  _id: false,
  blockId: { type: String, required: true },
  format: { type: String, required: true },
  title: { type: String, default: '' },
  suitabilityScore: { type: Number, required: true },
  coveredConceptIds: [{ type: String }],
  reasons: [{ type: String }]
});

const quizAttemptSchema = new mongoose.Schema({
  _id: false,
  attemptNumber: { type: Number, required: true },
  submittedAt: { type: Date, default: Date.now },
  scorePct: { type: Number, min: 0, max: 100, required: true },
  correctCount: { type: Number, default: 0 },
  totalCount: { type: Number, default: 0 },
  passed: { type: Boolean, default: false },
  recommendedRemediationBlockId: { type: String, default: null },
  answers: [{
    _id: false,
    questionIndex: Number,
    questionText: String,
    submittedAnswer: String,
    expectedAnswer: String,
    isCorrect: Boolean,
    feedback: String
  }]
});

const personalizedLessonPlanSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument', required: true },
  subtopicId: { type: String, required: true },
  cnvProfileVersion: { type: Number, default: 0 },
  approvedBlocksSignature: { type: String, default: '' },
  primaryBlockId: { type: String, default: null },
  primaryFormat: { type: String, default: null },
  activeBlockId: { type: String, default: null },
  viewedBlockIds: [{ type: String }],
  lessonStatus: {
    type: String,
    enum: ['not_started', 'in_progress', 'quiz_ready', 'remediation_needed', 'completed'],
    default: 'in_progress'
  },
  selectedBlockIds: [{ type: String }],
  orderedBlocks: [selectedBlockTraceSchema],
  requiredConceptIds: [{ type: String }],
  coveredConceptIds: [{ type: String }],
  conceptCoverageVerified: { type: Boolean, default: true },
  insufficientDimensionsExcluded: [{ type: String }],
  activeAdaptations: [{ type: String }],
  adaptiveRevisionCount: { type: Number, default: 0 },
  cnvPersonalization: {
    topCnvFocus: [{ type: String }],
    preferredModality: { type: String, default: '' },
    tutorSummary: { type: String, default: '' },
    personalizedGuidance: { type: String, default: '' },
    chunkedTakeaways: [{ type: String }],
    generatedBy: { type: String, enum: ['deterministic_cnv', 'groq_cnv_tutor'], default: 'deterministic_cnv' },
    generatedAt: { type: Date, default: null }
  },
  quizState: {
    passingThreshold: { type: Number, default: 60 },
    passed: { type: Boolean, default: false },
    bestScorePct: { type: Number, default: 0 },
    lastAttemptScorePct: { type: Number, default: null },
    attemptsCount: { type: Number, default: 0 },
    completedAt: { type: Date, default: null },
    attempts: [quizAttemptSchema]
  }
}, { timestamps: true });

personalizedLessonPlanSchema.index({ studentId: 1, documentId: 1, subtopicId: 1 }, { unique: true });

module.exports = mongoose.model('PersonalizedLessonPlan', personalizedLessonPlanSchema);
