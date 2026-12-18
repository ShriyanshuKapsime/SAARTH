const mongoose = require('mongoose');

const assessmentRecommendationSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AssessmentSession',
    required: true
  },
  dimensionId: { type: Number, min: 1, max: 12, required: true },
  dimensionKey: { type: String, required: true },
  pathway: {
    type: String,
    enum: [
      'literacy_reading_dyslexia_screen',
      'attention_executive_adhd_screen',
      'autism_developmental_screen',
      'mathematical_learning_screen',
      'language_development_screen',
      'motor_coordination_screen',
      'reassessment_low_evidence'
    ],
    required: true
  },
  supportNeedScore: { type: Number, min: 0, max: 1, required: true },
  evidenceQualityScore: { type: Number, min: 0, max: 1, required: true },
  persistenceFactor: { type: Number, min: 0, max: 1, required: true },
  routingPriority: { type: Number, min: 0, max: 1, required: true },
  triggerReasons: [{ type: String }],
  recommendedAction: { type: String, required: true },
  clinicalDisclaimer: {
    type: String,
    default: 'Screening priority only — NOT a clinical diagnosis. Qualified professionals must evaluate before any diagnostic conclusion.'
  },
  requiresConsentForObservation: { type: Boolean, default: true },
  status: {
    type: String,
    enum: ['pending_review', 'acknowledged', 'deferred', 'completed'],
    default: 'pending_review'
  }
}, { timestamps: true });

assessmentRecommendationSchema.index({ studentId: 1, routingPriority: -1 });

module.exports = mongoose.model('AssessmentRecommendation', assessmentRecommendationSchema);
