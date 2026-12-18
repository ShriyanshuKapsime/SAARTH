const mongoose = require('mongoose');

const comparisonTrialSchema = new mongoose.Schema({
  trialId: { type: String, required: true },
  comparisonType: {
    type: String,
    enum: ['text_vs_audio', 'diagram_vs_text', 'short_vs_detailed', 'independent_vs_guided', 'immediate_vs_delayed'],
    required: true
  },
  statedPreference: { type: String, default: null },
  conditionA: {
    label: String,
    score01: Number,
    conceptKey: String
  },
  conditionB: {
    label: String,
    score01: Number,
    conceptKey: String
  },
  moreEffectiveCondition: { type: String, default: 'comparable' },
  immediateScore01: { type: Number, default: null },
  delayedRetentionScore01: { type: Number, default: null },
  transferScore01: { type: Number, default: null },
  notes: { type: String, default: '' }
}, { _id: false });

const learningResponseProfileSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AssessmentSession',
    default: null
  },
  comparisons: [comparisonTrialSchema],
  effectiveModalitiesSummary: {
    preferredVsEffectiveAligned: { type: Boolean, default: null },
    effectiveFormatHints: [{ type: String }],
    guidanceNeedObserved: { type: String, enum: ['independent', 'moderate_scaffolding', 'guided', 'insufficient_data'], default: 'insufficient_data' }
  }
}, { timestamps: true });

module.exports = mongoose.model('LearningResponseProfile', learningResponseProfileSchema);
