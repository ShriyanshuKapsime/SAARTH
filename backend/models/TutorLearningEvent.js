const mongoose = require('mongoose');

const tutorLearningEventSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },
  conversationId: { type: String, required: true, index: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument', default: null },
  subtopicId: { type: String, default: null },
  conceptIds: [{ type: String }],
  eventType: {
    type: String,
    enum: [
      'concept_question',
      'problem_attempt',
      'hint_or_simplification',
      'strategy_switch',
      'comprehension_check_response',
      'alternative_block_suggested',
      'scope_redirection'
    ],
    required: true
  },
  adaptationStrategy: { type: String, default: null },
  detectedDifficulty: { type: Boolean, default: false },
  comprehensionOutcome: {
    type: String,
    enum: ['pending', 'understood', 'needs_review'],
    default: 'pending'
  },
  inputModality: { type: String, enum: ['text', 'voice'], default: 'text' },
  language: { type: String, default: 'en' },
  scopeLevel: { type: String, default: 'level_1_current' },
  metadata: {
    summary: { type: String, default: '' },
    recommendedBlockId: { type: String, default: null },
    recommendedFormat: { type: String, default: null }
  }
}, { timestamps: true });

tutorLearningEventSchema.index({ studentId: 1, createdAt: -1 });
tutorLearningEventSchema.index({ studentId: 1, documentId: 1, subtopicId: 1 });

module.exports = mongoose.model('TutorLearningEvent', tutorLearningEventSchema);
