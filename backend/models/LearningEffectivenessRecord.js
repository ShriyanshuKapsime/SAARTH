const mongoose = require('mongoose');

const blockOutcomeSchema = new mongoose.Schema({
  _id: false,
  blockId: { type: String, required: true },
  format: { type: String, default: 'detailed_explanation' },
  completed: { type: Boolean, default: false },
  preScore01: { type: Number, min: 0, max: 1, default: null },
  postScore01: { type: Number, min: 0, max: 1, default: null },
  hintsUsed: { type: Number, default: 0 },
  reattemptCount: { type: Number, default: 0 },
  durationMs: { type: Number, default: null },
  modalityUsed: { type: String, default: 'visual_text' },
  accessibilityUsed: [{ type: String }],
  helpRequested: { type: Boolean, default: false },
  masteryDelta: { type: Number, default: null },
  updatedAt: { type: Date, default: Date.now }
});

const learningEffectivenessRecordSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument', required: true },
  subtopicId: { type: String, required: true },
  conceptsTaught: [{ type: String }],
  selectedBlockIds: [{ type: String }],
  adaptationsApplied: [{ type: String }],
  blockOutcomes: [blockOutcomeSchema],
  preLearningScore01: { type: Number, min: 0, max: 1, default: null },
  postLearningScore01: { type: Number, min: 0, max: 1, default: null },
  improvementDelta: { type: Number, default: null },
  delayedRecallScore01: { type: Number, min: 0, max: 1, default: null },
  transferScore01: { type: Number, min: 0, max: 1, default: null },
  remainingDifficulties: [{ type: String }],
  effectiveAdaptations: [{ type: String }],
  preferredAlternativeFormats: [{ type: String }],
  effectivenessStatus: {
    type: String,
    enum: ['insufficient_data', 'effective_retained', 'needs_alternative_representation'],
    default: 'insufficient_data'
  },
  evidenceConfidence: { type: Number, min: 0, max: 1, default: 0 }
}, { timestamps: true });

learningEffectivenessRecordSchema.index({ studentId: 1, documentId: 1, subtopicId: 1 }, { unique: true });

module.exports = mongoose.model('LearningEffectivenessRecord', learningEffectivenessRecordSchema);
