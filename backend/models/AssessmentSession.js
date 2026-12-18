const mongoose = require('mongoose');

const assessmentSessionSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  blueprintId: { type: String, required: true },
  gradeBand: {
    type: String,
    enum: ['classes_1_2', 'classes_3_5', 'classes_6_8', 'classes_9_10', 'classes_11_12', 'adults'],
    required: true
  },
  learnerContext: {
    age: { type: Number, default: null },
    grade: { type: String, default: null },
    boardOrCurriculum: { type: String, default: null },
    preferredLanguage: { type: String, default: 'en' },
    languagesSpoken: [{ type: String }],
    instructionLanguage: { type: String, default: 'en' },
    educationalExposure: { type: String, default: 'standard' },
    accessibilityRequirements: [{ type: String }],
    preferredFormat: { type: String, default: 'multimodal' },
    interactionPreference: { type: String, default: 'guided' },
    pacingPreference: { type: String, default: 'self_paced' }
  },
  status: {
    type: String,
    enum: ['in_progress', 'paused', 'completed', 'abandoned'],
    default: 'in_progress'
  },
  currentModuleId: { type: String, enum: ['A', 'B', 'C', 'D', 'E', 'F'], default: 'A' },
  completedModules: [{ type: String }],
  administeredItemIds: [{ type: String }],
  currentItemId: { type: String, default: null },
  dimensionState: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  validityContext: {
    deviceType: { type: String, default: 'web' },
    interruptionsCount: { type: Number, default: 0 },
    timedConditionsReliable: { type: Boolean, default: true },
    conditionWarnings: [{ type: String }]
  },
  behavioralSummary: {
    languagesUsed: [{ type: String }],
    totalMouseClicks: { type: Number, default: 0 },
    totalErraticClicks: { type: Number, default: 0 },
    totalTabSwitches: { type: Number, default: 0 },
    totalFocusChanges: { type: Number, default: 0 },
    totalAnswerChanges: { type: Number, default: 0 },
    totalScrollReversals: { type: Number, default: 0 },
    totalScrollDistancePx: { type: Number, default: 0 },
    totalTouchEvents: { type: Number, default: 0 },
    totalTouchSlips: { type: Number, default: 0 },
    meanHesitationTimeMs: { type: Number, default: null },
    meanReadingVelocityWpm: { type: Number, default: null },
    totalTtsPlays: { type: Number, default: 0 },
    largerTextToggled: { type: Boolean, default: false },
    highContrastToggled: { type: Boolean, default: false }
  },
  scoringVersion: { type: String, default: 'v1.0-provisional-rubric' },
  startedAt: { type: Date, default: Date.now },
  pausedAt: { type: Date, default: null },
  resumedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null }
}, { timestamps: true });

assessmentSessionSchema.index({ studentId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('AssessmentSession', assessmentSessionSchema);
