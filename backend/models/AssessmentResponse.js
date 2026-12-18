const mongoose = require('mongoose');

/**
 * Immutable evidence record per administered assessment item.
 */
const assessmentResponseSchema = new mongoose.Schema({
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
  itemId: { type: String, required: true },
  dimensionId: { type: Number, min: 1, max: 12, required: true },
  dimensionKey: { type: String, required: true },
  moduleId: { type: String, enum: ['A', 'B', 'C', 'D', 'E', 'F'], required: true },
  rawResponse: { type: mongoose.Schema.Types.Mixed, default: null },
  voiceTranscript: { type: String, default: null },
  scoringResult: {
    score01: { type: Number, min: 0, max: 1, required: true },
    pointsEarned: { type: Number, required: true },
    maxPoints: { type: Number, required: true },
    isCorrect: { type: Boolean, default: null },
    rubricTier: { type: String, default: 'provisional' },
    calculationNote: { type: String, required: true }
  },
  errorClassification: { type: String, default: 'none' },
  attempts: { type: Number, default: 1 },
  firstAttemptScore01: { type: Number, min: 0, max: 1, default: null },
  improvementAfterFeedback: { type: Number, default: 0 },
  hintsUsed: { type: Number, default: 0 },
  replaysCount: { type: Number, default: 0 },
  instructionTimeMs: { type: Number, default: null },
  responseDurationMs: { type: Number, default: null },
  responseQuality: { type: Number, min: 0, max: 1, default: null },
  taskComplexity: { type: Number, min: 1, max: 5, default: 2 },
  modality: { type: String, default: 'interactive' },
  interrupted: { type: Boolean, default: false },
  telemetryAvailable: { type: Boolean, default: true },
  language: { type: String, default: 'en' },
  gradeBand: { type: String, required: true },
  deviceAccessibilityContext: {
    deviceType: { type: String, default: 'web' },
    ttsUsed: { type: Boolean, default: false },
    voiceInputUsed: { type: Boolean, default: false },
    untimedRequested: { type: Boolean, default: false },
    accessibilityFlags: [{ type: String }]
  },
  telemetry: {
    mouseClicks: { type: Number, default: 0 },
    erraticClicks: { type: Number, default: 0 },
    answerChanges: { type: Number, default: 0 },
    tabSwitches: { type: Number, default: 0 },
    focusChanges: { type: Number, default: 0 },
    idleGapsMs: { type: Number, default: 0 },
    hesitationTimeMs: { type: Number, default: null },
    preSubmitPauseMs: { type: Number, default: null },
    readingVelocityWpm: { type: Number, default: null },
    scrollBehavior: {
      scrollEvents: { type: Number, default: 0 },
      totalScrollDistancePx: { type: Number, default: 0 },
      scrollReversals: { type: Number, default: 0 },
      maxScrollDepthPct: { type: Number, default: 0 }
    },
    touchDynamics: {
      pointerType: { type: String, default: 'mouse' },
      touchCount: { type: Number, default: 0 },
      meanTouchDurationMs: { type: Number, default: null },
      touchSlipCount: { type: Number, default: 0 }
    },
    clickPatterns: {
      meanInterClickMs: { type: Number, default: null },
      burstClicksCount: { type: Number, default: 0 },
      blankAreaClicks: { type: Number, default: 0 }
    },
    ttsPlayCount: { type: Number, default: 0 },
    languagesUsed: [{ type: String }]
  },
  validityFlags: [{ type: String }],
  scoringVersion: { type: String, default: 'v1.0-provisional-rubric' },
  timestamp: { type: Date, default: Date.now, immutable: true }
}, { timestamps: false });

assessmentResponseSchema.index({ studentId: 1, sessionId: 1, dimensionKey: 1 });
assessmentResponseSchema.index({ sessionId: 1, itemId: 1 });

module.exports = mongoose.model('AssessmentResponse', assessmentResponseSchema);
